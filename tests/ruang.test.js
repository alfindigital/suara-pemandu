import test from 'node:test';
import assert from 'node:assert/strict';
import { IntiKuota } from '../server/kuota.js';
import { IntiRuang } from '../server/ruang.js';
import { GalatSfu } from '../server/sfu.js';
import { sidik } from '../server/umum.js';
import { SfuTiruan, ambilCatatan, simpananMap } from './bantu.js';

const MENIT = 60_000;
const KUNCI = 'kunci-pemandu-untuk-tes';
const BATAS = { pendengar: 3, menit: 90, jam: 220, hari: 7 };

async function siapkan({ batas = BATAS, jatah = 220 * 3600, sfu = new SfuTiruan() } = {}) {
  const t = { kini: Date.UTC(2027, 1, 1, 3), kabar: [], sfu };
  const jam = () => t.kini;
  t.kuota = new IntiKuota({ simpanan: simpananMap(), batasDetik: jatah, jam });
  t.simpanan = simpananMap();
  t.bangun = async () => {
    t.ruang = new IntiRuang({ simpanan: t.simpanan, sfu, kuota: t.kuota, batas, kabari: (x) => t.kabar.push(x), jam });
    await t.ruang.muat();
  };
  await t.bangun();
  assert.equal((await t.ruang.buat({ nama: 'Rombongan A', sidik: await sidik(KUNCI) })).galat, undefined);
  t.siaran = async () => {
    const h = await t.ruang.siarkan(KUNCI, 'tawaran', '0');
    assert.equal(h.galat, undefined);
    return (await t.ruang.siap(KUNCI, h.nomor)).siaran;
  };
  t.masuk = async (slot) => {
    const h = await t.ruang.dengar(slot);
    if (h.galat) return h;
    assert.deepEqual(await t.ruang.jawab(h.slot, 'jawaban'), { ok: true });
    return h;
  };
  // Memajukan jam sambil menjalankan alarm yang jatuh tempo, seperti Durable Object. Hasilnya berapa kali alarm jalan.
  t.maju = async (ms) => {
    const tujuan = t.kini + ms;
    let kali = 0;
    while (t.simpanan.kapan !== null && t.simpanan.kapan <= tujuan) {
      t.kini = Math.max(t.kini, t.simpanan.kapan);
      t.simpanan.kapan = null;
      kali += 1;
      await t.ruang.alarm();
    }
    t.kini = tujuan;
    return kali;
  };
  t.sesi = (slot) => t.sfu.semua.get(t.ruang.r.slot[slot].sesi);
  return t;
}

test('dari ruang kosong sampai siaran selesai, jatah kembali tepat', async () => {
  const t = await siapkan();
  assert.equal(t.ruang.keadaan().siaran, null);
  assert.deepEqual(await t.ruang.dengar(), { galat: 'belum-siaran' });
  const s = await t.ruang.siarkan(KUNCI, 'tawaran', '0');
  assert.equal(s.sdp, 'jawaban untuk tawaran');
  assert.deepEqual(await t.ruang.dengar(), { galat: 'belum-siaran' }, 'belum boleh sebelum pemandu benar-benar mengirim');
  await t.ruang.siap(KUNCI, s.nomor);
  const a = await t.masuk();
  assert.equal(a.sdp, 'tawaran sesi-2');
  await t.masuk();
  assert.equal(t.kuota.terpakai(), 2 * 90 * 60, 'dipesan penuh sampai siaran berakhir');
  assert.equal(t.ruang.keadaan(true).pendengar, 2);
  assert.equal(t.ruang.keadaan().pendengar, undefined, 'pendengar tidak diberi tahu jumlahnya');
  await t.maju(10 * MENIT);
  await t.ruang.pergi(a.slot);
  assert.equal(t.kuota.terpakai(), 10 * 60 + 90 * 60);
  await t.maju(5 * MENIT);
  const akhir = await t.ruang.akhiri(KUNCI);
  assert.equal(akhir.siaran, null);
  assert.equal(akhir.akhir.sebab, 'pemandu');
  assert.equal(t.kuota.terpakai(), 10 * 60 + 15 * 60);
  assert.deepEqual(t.sfu.mengalir(), []);
  assert.deepEqual(t.ruang.r.slot, {});
});

test('kunci salah tidak bisa apa-apa', async () => {
  const t = await siapkan();
  const s = await t.siaran();
  for (const k of ['salah', '', undefined, null, 5, 'x'.repeat(200)]) {
    assert.deepEqual(await t.ruang.siarkan(k, 'x', '0'), { galat: 'kunci' });
    assert.deepEqual(await t.ruang.siap(k, s.nomor), { galat: 'kunci' });
    assert.deepEqual(await t.ruang.akhiri(k), { galat: 'kunci' });
  }
  assert.equal(t.ruang.keadaan().siaran.nomor, s.nomor);
  assert.equal(JSON.stringify(t.ruang.r).includes(KUNCI), false, 'yang disimpan sidiknya, bukan kuncinya');
});

test('ruang penuh menolak, lalu menerima lagi setelah HP yang hilang diperiksa', async () => {
  const t = await siapkan();
  await t.siaran();
  const a = await t.masuk();
  await t.masuk(); await t.masuk();
  assert.deepEqual(await t.masuk(), { galat: 'penuh' });
  t.sesi(a.slot).status = 'mati';
  const n = t.sfu.panggilan;
  assert.deepEqual(await t.masuk(), { galat: 'penuh' }, 'pemeriksaan paling sering sekali tiap 10 detik');
  assert.equal(t.sfu.panggilan, n);
  t.kini += 11_000;
  assert.equal((await t.masuk()).galat, undefined);
  assert.equal(Object.keys(t.ruang.r.slot).length, 3);
});

test('jatah habis menolak pendengar baru dan tidak menyisakan slot', async () => {
  const t = await siapkan({ jatah: 90 * 60 + 100 });
  await t.siaran();
  const a = await t.masuk();
  assert.deepEqual(await t.masuk(), { galat: 'kuota' });
  assert.equal(Object.keys(t.ruang.r.slot).length, 1);
  assert.equal((await t.masuk(a.slot)).slot, a.slot, 'yang sudah masuk tetap bisa menyambung ulang');
  assert.equal(t.kuota.terpakai(), 90 * 60);
});

test('menyambung ulang memakai slot yang sama dan menutup sambungan lama lebih dulu', async () => {
  const t = await siapkan();
  await t.siaran();
  const a = await t.masuk();
  const lama = t.sesi(a.slot);
  const b = await t.masuk(a.slot);
  assert.equal(b.slot, a.slot);
  assert.equal(lama.terbuka, false);
  assert.equal(t.sfu.mengalir().length, 1);
  const rusak = t.sfu.rusak;
  t.sfu.rusak = (x) => x === 'tutup';
  assert.deepEqual(await t.ruang.dengar(a.slot), { galat: 'sfu' }, 'tanpa kepastian tertutup, sambungan kedua tidak dibuat');
  t.sfu.rusak = rusak;
  assert.equal((await t.masuk(a.slot)).slot, a.slot);
  assert.equal(t.sfu.mengalir().length, 1);
});

test('dua permintaan bersamaan untuk satu slot hanya menghasilkan satu sambungan', async () => {
  const t = await siapkan();
  await t.siaran();
  const a = await t.masuk();
  const [x, y] = await Promise.all([t.ruang.dengar(a.slot), t.ruang.dengar(a.slot)]);
  assert.deepEqual([x.galat, y.galat].sort(), ['berganti', undefined].sort());
  const h = await Promise.all([t.ruang.jawab(a.slot, 'j'), t.ruang.jawab(a.slot, 'j')]);
  assert.deepEqual(h.map((z) => z.ok ?? z.galat).sort(), [true, 'berganti'].sort());
  assert.equal(t.sfu.mengalir().length, 1);
});

test('batas waktu mengakhiri siaran, juga kalau pemandu terus menyambung ulang', async () => {
  const t = await siapkan();
  const s = await t.siaran();
  await t.masuk();
  await t.maju(80 * MENIT);
  const lagi = await t.siaran();
  assert.equal(lagi.habis, s.habis);
  assert.notEqual(lagi.nomor, s.nomor);
  await t.maju(10 * MENIT);
  assert.equal(t.ruang.keadaan().siaran, null);
  assert.equal(t.ruang.keadaan().akhir.sebab, 'waktu');
  assert.deepEqual(t.sfu.mengalir(), []);
  assert.equal(t.kuota.terpakai(), 90 * 60);
  assert.equal((await t.siaran()).habis, t.kini + 90 * MENIT, 'siaran baru punya batas waktu baru');
});

test('pemandu hilang: pendengar diberi tahu, lalu siaran ditutup setelah lima menit', async () => {
  const t = await siapkan();
  const s = await t.siaran();
  await t.masuk();
  t.sfu.semua.get(t.ruang.r.siaran.sesi).status = 'mati';
  await t.maju(5 * MENIT);
  assert.equal(t.ruang.keadaan().siaran.putus, true);
  await t.maju(4 * MENIT);
  assert.ok(t.ruang.keadaan().siaran);
  assert.notEqual((await t.siaran()).nomor, s.nomor, 'pemandu masih sempat kembali');
  assert.equal(t.ruang.keadaan().siaran.putus, false);
  t.sfu.semua.get(t.ruang.r.siaran.sesi).status = 'mati';
  await t.maju(11 * MENIT);
  assert.equal(t.ruang.keadaan().siaran, null);
  assert.equal(t.ruang.keadaan().akhir.sebab, 'putus');
});

test('pendengar yang tidak menemukan suara pemandu membuat putusnya ketahuan saat itu juga', async () => {
  const t = await siapkan();
  await t.siaran();
  const a = await t.masuk();
  const sumber = t.sfu.semua.get(t.ruang.r.siaran.sesi);
  sumber.terbuka = false;
  assert.deepEqual(await t.ruang.dengar(a.slot), { galat: 'belum-suara' });
  assert.equal(t.ruang.keadaan().siaran.putus, false, 'sesinya masih hidup');
  sumber.status = 'mati';
  const n = t.sfu.panggilan;
  assert.deepEqual(await t.ruang.dengar(a.slot), { galat: 'belum-suara' });
  assert.equal(t.sfu.panggilan - n, 2, 'pemandu ditanya paling sering sekali tiap 10 detik');
  t.kini += 11_000;
  await t.ruang.dengar(a.slot);
  assert.equal(t.ruang.keadaan().siaran.putus, true);
  assert.equal(t.kabar.at(-1), 'semua');
  await t.maju(5 * MENIT);
  assert.equal(t.ruang.keadaan().akhir.sebab, 'putus', 'ditutup tepat lima menit sesudah ketahuan');
});

test('pemandu pindah HP: siaran lama ditutup dan nomor lama tidak berlaku', async () => {
  const t = await siapkan();
  const a = await t.siaran();
  const lama = t.sfu.semua.get(t.ruang.r.siaran.sesi);
  const b = await t.siaran();
  assert.deepEqual(await t.ruang.siap(KUNCI, a.nomor), { galat: 'berganti' });
  assert.equal(t.ruang.keadaan().siaran.nomor, b.nomor);
  await t.maju(2_000);
  assert.equal(lama.terbuka, false, 'ditutup alarm paling lama dua detik kemudian');
  assert.deepEqual(t.ruang.r.sisa, []);
});

test('pemandu menyambung lagi tanpa menunggu sambungan lamanya tertutup', async () => {
  const t = await siapkan();
  await t.siaran();
  let lepaskan;
  t.sfu.tunda = (langkah) => (langkah === 'tutup' ? new Promise((r) => { lepaskan = r; }) : undefined);
  const b = await t.siaran(); // macet selamanya kalau penutupannya ditunggu
  assert.equal(t.ruang.keadaan().siaran.nomor, b.nomor);
  const alarm = t.maju(2_000);
  await new Promise((r) => { setImmediate(r); });
  lepaskan();
  await alarm;
  assert.deepEqual(t.ruang.r.sisa, []);
});

test('HP lain yang gagal mengambil alih tidak menyentuh siaran yang sedang berjalan', async () => {
  const t = await siapkan();
  const a = await t.siaran();
  await t.masuk();
  t.kabar.length = 0;
  const b = await t.ruang.siarkan(KUNCI, 'tawaran dari HP lain', '0'); // tidak pernah tersambung, lalu dibatalkan
  assert.equal(b.galat, undefined);
  await t.maju(12 * MENIT);
  assert.equal(t.ruang.keadaan().siaran.nomor, a.nomor);
  assert.equal(t.ruang.keadaan().siaran.putus, false);
  assert.equal(t.sfu.mengalir().length, 1, 'pendengar tetap mendengar HP lama');
  assert.deepEqual(t.kabar, []);
  await t.bangun();
  assert.equal((await t.ruang.siap(KUNCI, b.nomor)).siaran.nomor, b.nomor, 'HP yang lambat tersambung tetap bisa mengambil alih');
  assert.deepEqual(t.kabar, ['semua']);
});

test('siaran yang sudah berakhir tidak hidup lagi oleh upaya menyambung yang masih berjalan', async () => {
  const lepas = [];
  const t = await siapkan();
  await t.siaran();
  await t.masuk();
  t.sfu.tunda = (langkah) => (langkah === 'terbitkan' ? new Promise((r) => { lepas.push(r); }) : undefined);
  const menggantung = t.ruang.siarkan(KUNCI, 'sambung lagi', '0');
  await new Promise((r) => { setTimeout(r, 20); });
  assert.equal(lepas.length, 1);
  await t.ruang.akhiri(KUNCI);
  lepas[0]();
  assert.deepEqual(await menggantung, { galat: 'berganti' });
  assert.equal(t.ruang.keadaan().siaran, null);

  t.sfu.tunda = async () => {};
  const x = await t.ruang.siarkan(KUNCI, 'belum pernah siaran', '0');
  await t.ruang.akhiri(KUNCI);
  await t.bangun();
  assert.deepEqual(await t.ruang.siap(KUNCI, x.nomor), { galat: 'berganti' }, 'diakhiri sebelum sempat siap');

  await t.siaran();
  await t.maju(89 * MENIT);
  const y = await t.ruang.siarkan(KUNCI, 'sambung lagi', '0');
  await t.maju(2 * MENIT);
  assert.equal(t.ruang.keadaan().akhir.sebab, 'waktu');
  assert.deepEqual(await t.ruang.siap(KUNCI, y.nomor), { galat: 'berganti' }, 'batas waktu lewat di tengah upaya');
  assert.deepEqual(t.sfu.mengalir(), []);
});

test('HP lama yang sedang menyambung sendiri tidak merebut balik siaran yang baru diambil alih', async () => {
  const lepas = [];
  const t = await siapkan();
  await t.siaran();
  const b = await t.ruang.siarkan(KUNCI, 'HP baru', '0');
  t.sfu.tunda = (langkah) => (langkah === 'terbitkan' ? new Promise((r) => { lepas.push(r); }) : undefined);
  const lama = t.ruang.siarkan(KUNCI, 'HP lama', '0');
  await new Promise((r) => { setTimeout(r, 20); });
  assert.equal((await t.ruang.siap(KUNCI, b.nomor)).siaran.nomor, b.nomor);
  lepas[0]();
  assert.deepEqual(await lama, { galat: 'berganti' });
  assert.equal(t.ruang.keadaan().siaran.nomor, b.nomor);
});

test('menyambung ulang terus-menerus tidak menumpuk sambungan lama', async () => {
  const t = await siapkan();
  for (let i = 0; i < 30; i += 1) {
    await t.siaran();
    assert.ok(t.ruang.r.sisa.length <= 4, String(t.ruang.r.sisa.length));
  }
  await t.maju(5_000);
  assert.equal([...t.sfu.semua.values()].filter((x) => x.terbuka).length, 1);
});

test('penutupan gagal: jatah belum dikembalikan, dicoba lagi sampai pasti', async () => {
  const t = await siapkan();
  await t.siaran();
  await t.masuk();
  await t.maju(10 * MENIT);
  t.sfu.rusak = (x) => x === 'tutup' || x === 'cek';
  await t.ruang.akhiri(KUNCI);
  assert.equal(t.ruang.keadaan().siaran, null, 'di layar siaran sudah selesai');
  assert.equal(t.kuota.terpakai(), 90 * 60);
  assert.equal(t.sfu.mengalir().length, 1);
  for (let i = 0; i < 10; i += 1) assert.deepEqual(await t.ruang.siarkan(KUNCI, 'x', '0'), { galat: 'sfu' }, 'siaran baru menunggu yang lama padam');
  await t.maju(2 * MENIT);
  assert.equal(t.sfu.mengalir().length, 1);
  assert.equal(Object.keys(t.ruang.r.slot).length, 1, 'menekan Mulai berkali-kali tidak menghabiskan jatah percobaan');
  t.sfu.rusak = () => false;
  await t.maju(2 * MENIT);
  assert.deepEqual(t.sfu.mengalir(), []);
  assert.deepEqual(t.ruang.r.slot, {});
  assert.ok(t.kuota.terpakai() >= 10 * 60 && t.kuota.terpakai() <= 14 * 60, String(t.kuota.terpakai()));
  assert.ok(await t.siaran());
});

test('Cloudflare mati total: penutupan dicoba enam kali dalam sepuluh menit, lalu berhenti', async () => {
  const t = await siapkan();
  await t.siaran();
  await t.masuk();
  await t.maju(10 * MENIT);
  let tutup = 0;
  t.sfu.rusak = (x) => { tutup += x === 'tutup'; return true; };
  await t.ruang.akhiri(KUNCI);
  assert.equal(await t.maju(12 * MENIT), 5);
  assert.equal(tutup, 6);
  assert.deepEqual(t.ruang.r.slot, {});
  assert.equal(t.kuota.terpakai(), 90 * 60, 'jatah tidak dikembalikan kalau suaranya belum pasti berhenti');
  assert.equal(t.simpanan.kapan, t.ruang.r.habis, 'alarm berikutnya baru saat ruang dihapus');
  assert.deepEqual(ambilCatatan(), ['ruang: penutupan siaran tidak terkonfirmasi, dilepas']);
});

// HP lama yang sudah digantikan masih mengirim suara, dan Cloudflare menolak menutup sumbernya saja.
async function sumberLamaMembandel() {
  const t = await siapkan();
  await t.siaran();
  await t.masuk();
  const lama = t.ruang.r.siaran.sesi;
  const tutup = t.sfu.tutup.bind(t.sfu);
  t.sfu.tutup = async (id) => { if (id === lama) throw new GalatSfu('tutup', 503, 'temporarily_unavailable_error'); return tutup(id); };
  await t.siaran();
  return t;
}
const HANYA_SUMBER = ['ruang: sumber lama tidak terkonfirmasi padam, dilepas'];

test('menekan Mulai berulang kali tidak menghabiskan percobaan menutup sumber lama', async () => {
  const t = await sumberLamaMembandel();
  await t.ruang.akhiri(KUNCI);
  for (let i = 0; i < 12; i += 1) assert.deepEqual(await t.ruang.siarkan(KUNCI, 'tawaran', '0'), { galat: 'sfu' });
  assert.equal(t.ruang.r.sisa.length, 1, 'sumbernya masih dicatat');
  assert.equal(Object.keys(t.ruang.r.slot).length, 1, 'suaranya masih mengalir, jadi tempatnya belum dilepas');
  assert.equal(t.sfu.mengalir().length, 1);
  assert.equal(t.kuota.terpakai(), 5400, 'pesanannya masih utuh');
  await t.maju(15 * MENIT);
  assert.deepEqual([t.ruang.r.siaran, t.ruang.r.sisa, Object.keys(t.ruang.r.slot)], [null, [], []]);
  assert.equal(t.kuota.terpakai(), 5400, 'tidak pernah pasti padam, jadi tidak dikembalikan');
  assert.ok(ambilCatatan().length >= 1);
});

test('sumber lama yang tidak pernah pasti padam: sisa pesanan tidak dikembalikan walau siaran barunya berakhir rapi', async () => {
  const t = await sumberLamaMembandel();
  await t.maju(15 * MENIT);
  assert.deepEqual(t.ruang.r.sisa, []);
  assert.deepEqual(ambilCatatan(), HANYA_SUMBER);
  await t.siaran();
  await t.maju(MENIT);
  await t.ruang.akhiri(KUNCI);
  assert.deepEqual([t.ruang.r.siaran, Object.keys(t.ruang.r.slot)], [null, []]);
  assert.equal(t.kuota.terpakai(), 5400);

  // Siaran berikutnya bersih lagi.
  await t.siaran();
  await t.masuk();
  await t.maju(MENIT);
  await t.ruang.akhiri(KUNCI);
  assert.equal(t.kuota.terpakai(), 5460);
});

test('pemeriksaan berkala tiap 5 menit, dan tidak menulis apa pun selama tenang', async () => {
  const t = await siapkan();
  await t.siaran();
  await t.masuk(); await t.masuk();
  const { simpan } = t.simpanan;
  let tulis = 0;
  t.simpanan.simpan = (x) => { tulis += 1; return simpan(x); };
  assert.equal(await t.maju(60 * MENIT), 12);
  assert.equal(tulis, 0);
  t.sfu.rusak = () => true;
  assert.ok((await t.maju(25 * MENIT)) <= 5, 'alarm tidak berputar cepat saat Cloudflare tidak menjawab');
});

test('pemutus arus: alarm paling banyak sekitar 20 kali semenit', async () => {
  const t = await siapkan();
  t.kini = Math.ceil(t.kini / MENIT) * MENIT;
  let kali = 0;
  for (let i = 0; i < 55; i += 1) { await t.siaran(); kali += await t.maju(1_000); }
  assert.ok(kali >= 15 && kali <= 21, String(kali));
  await t.maju(6 * MENIT);
  assert.deepEqual(t.ruang.r.sisa, []);
  assert.equal(await t.maju(30 * MENIT), 6, 'kembali normal sesudahnya');
  assert.deepEqual(ambilCatatan(), ['ruang: alarm terlalu sering, dijarangkan']);
});

test('penyimpanan menolak saat siaran berakhir: suaranya tetap padam', async () => {
  const t = await siapkan();
  await t.siaran();
  await t.masuk();
  t.simpanan.simpan = async () => { throw new Error('jatah tulis harian habis'); };
  await assert.rejects(t.ruang.akhiri(KUNCI), /jatah tulis/);
  assert.deepEqual(t.sfu.mengalir(), []);
  assert.deepEqual(ambilCatatan(), ['ruang: jatah tulis harian habis']);
});

test('suara yang lewat batas waktu karena gagal ditutup tetap ditagihkan ke jatah', async () => {
  const t = await siapkan();
  await t.siaran();
  await t.masuk();
  await t.maju(80 * MENIT);
  t.sfu.rusak = (x) => x === 'tutup' || x === 'cek';
  await t.maju(20 * MENIT);
  t.sfu.rusak = () => false;
  await t.maju(2 * MENIT);
  assert.deepEqual(t.sfu.mengalir(), []);
  assert.ok(t.kuota.terpakai() >= 100 * 60, String(t.kuota.terpakai()));
});

test('pendengar yang tidak menyelesaikan sambungan dilepas, yang menunda ditutup dulu', async () => {
  const t = await siapkan();
  await t.siaran();
  const a = await t.ruang.dengar();
  const b = await t.ruang.dengar();
  t.sesi(b.slot).lambat = true;
  await t.ruang.jawab(b.slot, 'j');
  const sesiB = t.sesi(b.slot);
  await t.maju(5 * MENIT);
  assert.equal(t.ruang.r.slot[a.slot], undefined);
  assert.equal(t.ruang.r.slot[b.slot], undefined);
  sesiB.status = 'hidup';
  assert.deepEqual(t.sfu.mengalir(), [], 'tersambung belakangan pun tidak mendapat suara');
});

test('pendengar masuk saat suara pemandu belum mengalir: diminta coba lagi, tanpa memakai jatah', async () => {
  const t = await siapkan();
  await t.siaran();
  t.sfu.semua.get(t.ruang.r.siaran.sesi).terbuka = false;
  assert.deepEqual(await t.ruang.dengar(), { galat: 'belum-suara' });
  assert.equal(t.kuota.terpakai(), 0);
  assert.deepEqual(t.ruang.r.slot, {});
});

test('bisu diteruskan ke semua, sekali saja', async () => {
  const t = await siapkan();
  await t.ruang.bisu(true);
  await t.siaran();
  t.kabar.length = 0;
  for (let i = 0; i < 2; i += 1) { t.kini += 1_000; assert.equal(await t.ruang.bisu(true), true); }
  assert.deepEqual(t.kabar, ['semua']);
  assert.equal(t.ruang.keadaan().siaran.bisu, true);
});

test('pemandu yang menyambung lagi sambil bisu: rombongan tidak sempat melihatnya terbuka', async () => {
  const t = await siapkan();
  await t.siaran();
  await t.ruang.bisu(true);
  const h = await t.ruang.siarkan(KUNCI, 'tawaran', '0');
  t.kabar.length = 0;
  assert.equal((await t.ruang.siap(KUNCI, h.nomor, true)).siaran.bisu, true);
  assert.deepEqual(t.kabar, ['semua'], 'satu kabar, sudah berisi keadaan bisu');
  assert.equal((await t.siaran()).bisu, false, 'HP lain yang mengambil alih tanpa bisu');
});

test('pesan bisu yang membanjir ditolak dan tidak menulis penyimpanan', async () => {
  const t = await siapkan();
  await t.siaran();
  const { simpan } = t.simpanan;
  let tulis = 0;
  t.simpanan.simpan = (x) => { tulis += 1; return simpan(x); };
  let diterima = 0;
  for (let i = 0; i < 3000; i += 1) { t.kini += 1; diterima += await t.ruang.bisu(i % 2 === 0); }
  assert.ok(diterima <= 10 && tulis <= 10, `${diterima} diterima, ${tulis} ditulis`);
});

test('server tidur lalu bangun di tengah siaran: tidak ada yang hilang', async () => {
  const t = await siapkan();
  await t.siaran();
  const a = await t.masuk();
  await t.bangun();
  assert.equal(t.ruang.keadaan(true).pendengar, 1);
  assert.equal((await t.masuk(a.slot)).slot, a.slot);
  await t.ruang.akhiri(KUNCI);
  assert.deepEqual(t.sfu.mengalir(), []);
});

test('alarm yang hilang dipasang lagi saat server bangun, yang masih ada tidak digeser', async () => {
  const t = await siapkan();
  await t.siaran();
  await t.maju(7 * MENIT);
  const { kapan } = t.simpanan;
  await t.bangun();
  assert.equal(t.simpanan.kapan, kapan);
  t.simpanan.kapan = null;
  const { alarm } = t.simpanan;
  t.simpanan.alarm = async () => { throw new Error('jatah tulis harian habis'); };
  await t.bangun();
  assert.ok(t.ruang.keadaan().siaran, 'ruang tetap bisa dibuka');
  assert.deepEqual(ambilCatatan(), ['ruang: jatah tulis harian habis']);
  t.simpanan.alarm = alarm;
  await t.bangun();
  assert.notEqual(t.simpanan.kapan, null);
  await t.maju(84 * MENIT);
  assert.equal(t.ruang.r.siaran, null, 'siaran tetap berakhir di menit ke-90');
});

test('ruang terhapus sendiri, dan tiap siaran memperpanjang umurnya', async () => {
  const t = await siapkan();
  await t.maju(6 * 24 * 60 * MENIT);
  await t.siaran();
  await t.ruang.akhiri(KUNCI);
  await t.maju(6 * 24 * 60 * MENIT);
  assert.equal(t.ruang.keadaan().nama, 'Rombongan A');
  assert.deepEqual(await t.ruang.buat({ nama: 'B', sidik: 'x' }), { galat: 'terpakai' });
  await t.maju(24 * 60 * MENIT + 1000);
  assert.equal(t.simpanan.dihapus, true);
  assert.equal(t.kabar.at(-1), 'hapus');
  for (const f of ['siarkan', 'siap', 'akhiri', 'dengar']) assert.deepEqual(await t.ruang[f](KUNCI, 'x', '0'), { galat: 'tidak-ada' }, f);
  assert.deepEqual(t.ruang.keadaan(), { galat: 'tidak-ada' });
  assert.deepEqual(await t.ruang.jawab('x', 'y'), { galat: 'berganti' });
  assert.deepEqual(await t.ruang.pergi('x'), { ok: true });
});

test('nama slot aneh tidak menyentuh bagian dalam objek', async () => {
  const t = await siapkan();
  await t.siaran();
  for (const x of ['__proto__', 'constructor', 'toString', 5, {}, null]) {
    assert.deepEqual(await t.ruang.jawab(x, 'y'), { galat: 'berganti' });
    assert.deepEqual(await t.ruang.pergi(x), { ok: true });
  }
  assert.match((await t.ruang.dengar('__proto__')).slot, /^[\w-]{24}$/);
});

test('satu alarm tidak melewati 50 permintaan keluar, batas paket gratis', async () => {
  const t = await siapkan({ batas: { ...BATAS, pendengar: 120 }, jatah: 1e9 });
  await t.siaran();
  for (let i = 0; i < 120; i += 1) { const h = await t.masuk(); if (i % 2) Object.assign(t.sesi(h.slot), { status: 'belum' }); }
  for (let i = 0; i < 6; i += 1) {
    const n = t.sfu.panggilan;
    assert.equal(await t.maju(5 * MENIT), 1);
    assert.ok(t.sfu.panggilan - n >= 40 && t.sfu.panggilan - n <= 50, String(t.sfu.panggilan - n));
  }
});

test('pemandu pindah HP lalu mengakhiri: pendengar di sumber lama ikut dipadamkan sebelum dilepas', async () => {
  const t = await siapkan();
  await t.siaran();
  await t.masuk();
  const lama = t.ruang.r.siaran.sesi;
  const tutup = t.sfu.tutup;
  t.sfu.tutup = async (id) => { if (id === lama) throw new Error('belum bisa'); return tutup.call(t.sfu, id); };
  await t.siaran();
  await t.ruang.akhiri(KUNCI);
  assert.equal(t.sfu.mengalir().length, 1);
  assert.equal(Object.keys(t.ruang.r.slot).length, 1, 'masih dihitung selama suaranya mengalir');
  assert.deepEqual(ambilCatatan(), ['ruang: belum bisa']);
  t.sfu.tutup = tutup;
  await t.maju(MENIT);
  assert.deepEqual(t.sfu.mengalir(), []);
  assert.deepEqual(t.ruang.r.slot, {});
});

test('pendengar yang sedang menyambung ulang tidak kehilangan tempatnya', async () => {
  const t = await siapkan();
  await t.siaran();
  const a = await t.masuk();
  await t.maju(12 * MENIT);
  let lepaskan;
  t.sfu.tunda = (langkah) => (langkah === 'langgan' ? new Promise((r) => { lepaskan = r; }) : undefined);
  const ulang = t.ruang.dengar(a.slot);
  await new Promise((r) => { setImmediate(r); });
  await t.ruang.alarm();
  lepaskan();
  assert.equal((await ulang).slot, a.slot);
});

test('pendengar yang menjawab tepat saat hendak dilepas tidak jadi dilepas', async () => {
  const t = await siapkan();
  await t.siaran();
  await t.masuk();
  const a = await t.ruang.dengar();
  const cek = t.sfu.cek;
  t.sfu.cek = async (id) => { if (id === t.ruang.r.siaran.sesi) return 'hidup'; await t.ruang.jawab(a.slot, 'j'); return cek.call(t.sfu, id); };
  t.kini += 2 * MENIT;
  await t.ruang.alarm();
  assert.equal(t.sfu.mengalir().length, 2);
  assert.equal(Object.keys(t.ruang.r.slot).length, 2);
});

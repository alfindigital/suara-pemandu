import test from 'node:test';
import assert from 'node:assert/strict';
import { IntiKuota } from '../server/kuota.js';
import { IntiRuang } from '../server/ruang.js';
import { sidik } from '../server/umum.js';
import { SfuTiruan, simpananMap } from './bantu.js';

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
    await t.ruang.siap(KUNCI, h.nomor);
    return h;
  };
  t.masuk = async (slot) => {
    const h = await t.ruang.dengar(slot);
    if (h.galat) return h;
    assert.deepEqual(await t.ruang.jawab(h.slot, 'jawaban'), { ok: true });
    return h;
  };
  // Memajukan jam sambil menjalankan alarm yang jatuh tempo, seperti Durable Object.
  t.maju = async (ms) => {
    const tujuan = t.kini + ms;
    while (t.simpanan.kapan !== null && t.simpanan.kapan <= tujuan) {
      t.kini = Math.max(t.kini, t.simpanan.kapan);
      t.simpanan.kapan = null;
      await t.ruang.alarm();
    }
    t.kini = tujuan;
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
  assert.equal(t.ruang.keadaan().siaran.aktif, true);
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
  await t.maju(MENIT);
  assert.equal(t.ruang.keadaan().siaran.putus, true);
  await t.maju(4 * MENIT);
  assert.ok(t.ruang.keadaan().siaran);
  assert.notEqual((await t.siaran()).nomor, s.nomor, 'pemandu masih sempat kembali');
  assert.equal(t.ruang.keadaan().siaran.putus, false);
  t.sfu.semua.get(t.ruang.r.siaran.sesi).status = 'mati';
  await t.maju(7 * MENIT);
  assert.equal(t.ruang.keadaan().siaran, null);
  assert.equal(t.ruang.keadaan().akhir.sebab, 'putus');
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
  assert.deepEqual(await t.ruang.siarkan(KUNCI, 'x', '0'), { galat: 'sfu' }, 'siaran baru menunggu yang lama padam');
  await t.maju(2 * MENIT);
  t.sfu.rusak = () => false;
  await t.maju(MENIT);
  assert.deepEqual(t.sfu.mengalir(), []);
  assert.deepEqual(t.ruang.r.slot, {});
  assert.ok(t.kuota.terpakai() >= 10 * 60 && t.kuota.terpakai() <= 13 * 60, String(t.kuota.terpakai()));
  assert.equal((await t.siaran()).galat, undefined);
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
  await t.maju(2 * MENIT + 1000);
  assert.equal(t.ruang.r.slot[a.slot], undefined);
  await t.maju(2 * MENIT);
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
  await t.ruang.bisu(true); await t.ruang.bisu(true);
  assert.deepEqual(t.kabar, ['semua']);
  assert.equal(t.ruang.keadaan().siaran.bisu, true);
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
    await t.maju(MENIT);
    assert.ok(t.sfu.panggilan - n <= 50, String(t.sfu.panggilan - n));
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
  t.sfu.tutup = tutup;
  await t.maju(MENIT);
  assert.deepEqual(t.sfu.mengalir(), []);
  assert.deepEqual(t.ruang.r.slot, {});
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

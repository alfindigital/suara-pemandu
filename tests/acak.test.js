// Urutan kejadian acak dengan jawaban Cloudflare yang datang tidak berurutan.
// Penghitung lugu di sini hanya melihat Cloudflare tiruan, bukan catatan server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { IntiKuota } from '../server/kuota.js';
import { IntiRuang } from '../server/ruang.js';
import { SfuTiruan, simpananMap } from './bantu.js';

const KUNCI = 'kunci-pemandu-untuk-tes';
const MENIT = 60_000;

function pengacak(benih) {
  let a = benih >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const tenang = () => new Promise((r) => { setImmediate(r); });

async function jalankan(benih, langkah, intip = () => {}) {
  const acak = pengacak(benih);
  const pilih = (daftar) => daftar[Math.floor(acak() * daftar.length)];
  const antre = [];
  const tunda = () => new Promise((r) => { antre.push(r); });
  const gagalkan = benih % 3 === 0 ? 0 : 0.08;
  const sfu = new SfuTiruan({ tunda, rusak: () => acak() < gagalkan });
  let kini = Date.UTC(2027, 0, 31, 22) + Math.floor(acak() * 3 * 60 * MENIT);
  const jam = () => kini;
  const batas = { pendengar: 4, menit: 90, jam: 1, hari: 7 };
  const jatah = pilih([4 * 90 * 60, 1e9]);
  const inti = new IntiKuota({ simpanan: simpananMap(), batasDetik: jatah, jam });
  const kuota = { pesan: async (d) => { await tunda(); return inti.pesan(d); }, kembali: async (x) => { await tunda(); return inti.kembali(x); } };
  const simpanan = simpananMap();
  const ruang = new IntiRuang({ simpanan, sfu, kuota, batas, kabari: () => {}, jam });
  // Hitungan sidik selesai pada waktu yang tidak tentu, sehingga urutan satu benih tidak bisa diulang.
  ruang.cocok = async (kunci) => kunci === KUNCI;
  await ruang.buat({ nama: 'Acak', sidik: 'x' });

  let didengar = 0;
  let alarmJalan = false;
  let menyala = 0;
  const slot = [];
  const jalan = new Set();
  const mulai = (p) => { jalan.add(p); p.finally(() => jalan.delete(p)); };

  const siaran = async () => { const h = await ruang.siarkan(KUNCI, 't', '0'); if (!h.galat && acak() < 0.85) await ruang.siap(KUNCI, h.nomor); };
  const masuk = async (id) => {
    const h = await ruang.dengar(id);
    if (h.galat) return;
    slot.push(h.slot);
    if (acak() < 0.1) return;
    const sesi = ruang.r?.slot[h.slot]?.sesi;
    if (sesi && acak() < 0.1) sfu.semua.get(sesi).lambat = true;
    await ruang.jawab(h.slot, 'j');
  };

  const periksa = (saat) => {
    intip(ruang, sfu, saat);
    const catat = Object.values(ruang.r?.slot ?? {});
    const dikenal = new Set(catat.filter((p) => p.dijawab).map((p) => p.sesi));
    const alir = sfu.mengalir();
    menyala = Math.max(menyala, alir.length);
    for (const id of alir) assert.ok(dikenal.has(id), `benih ${benih} ${saat}: ${id} mengalir tanpa slot`);
    assert.ok(catat.length <= batas.pendengar, `benih ${benih} ${saat}: slot ${catat.length}`);
    assert.ok(inti.terpakai() >= didengar - 2 * slot.length, `benih ${benih} ${saat}: tercatat ${inti.terpakai()}, didengar ${didengar}`);
    if (!gagalkan) assert.ok(inti.terpakai() <= jatah, `benih ${benih} ${saat}: lewat jatah`);
  };
  // Jam dimajukan per potongan kecil supaya penghitung lugu tepat pada detiknya.
  const maju = async (ms) => {
    for (let sisa = ms; sisa > 0; sisa -= 10_000) {
      const potong = Math.min(sisa, 10_000);
      kini += potong;
      didengar += (sfu.mengalir().length * potong) / 1000;
      if (!alarmJalan && simpanan.kapan !== null && simpanan.kapan <= kini) {
        alarmJalan = true;
        simpanan.kapan = null;
        mulai(ruang.alarm().finally(() => { alarmJalan = false; }));
      }
      await tenang();
      while (acak() < 0.7 && antre.length) { antre.splice(Math.floor(acak() * antre.length), 1)[0](); await tenang(); }
      periksa('maju');
    }
  };

  for (let i = 0; i < langkah; i += 1) {
    const x = acak();
    if (antre.length && x < 0.55) antre.splice(Math.floor(acak() * antre.length), 1)[0]();
    else if (x < 0.62) mulai(siaran());
    else if (x < 0.76) mulai(masuk(slot.length && acak() < 0.5 ? pilih(slot) : undefined));
    else if (x < 0.81 && slot.length) mulai(ruang.pergi(pilih(slot)));
    else if (x < 0.83) mulai(ruang.akhiri(KUNCI));
    else if (x < 0.88) { const s = pilih([...sfu.semua.values()].filter((y) => y.status === 'hidup')); if (s) s.status = 'mati'; }
    else if (x < 0.92) { const s = pilih([...sfu.semua.values()].filter((y) => y.dijawab && y.status === 'belum')); if (s) s.status = 'hidup'; }
    else await maju(Math.floor(acak() * 4 * MENIT));
    await tenang();
    periksa(`langkah ${i}`);
  }

  // Penutup: Cloudflare sehat lagi, pemandu mengakhiri, semua harus padam dan jatah cocok dengan yang didengar.
  sfu.rusak = () => false;
  mulai(ruang.akhiri(KUNCI));
  for (let i = 0; i < 4000 && (jalan.size || antre.length || Object.keys(ruang.r?.slot ?? {}).length || ruang.r?.siaran); i += 1) {
    while (antre.length) { antre.shift()(); await tenang(); }
    await maju(10_000);
  }
  periksa('akhir');
  assert.deepEqual(sfu.mengalir(), [], `benih ${benih}`);
  assert.deepEqual(ruang.r.slot, {}, `benih ${benih}`);
  return { menyala, didengar };
}

for (const bagian of [0, 1, 2, 3]) {
  test(`urutan acak bagian ${bagian + 1}: tidak ada suara mengalir tanpa tercatat`, async () => {
    let ramai = 0;
    let detik = 0;
    for (let i = 0; i < 60; i += 1) { const h = await jalankan(bagian * 1000 + i, 220); ramai += h.menyala >= 2; detik += h.didengar; }
    // Tes yang tidak pernah punya pendengar tidak membuktikan apa-apa.
    assert.ok(ramai >= 30, `hanya ${ramai} dari 60 urutan yang sempat punya dua pendengar`);
    assert.ok(detik > 8_000, String(detik));
  });
}

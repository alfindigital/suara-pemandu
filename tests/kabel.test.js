// Kabar ruang lewat WebSocket, dijalankan dengan browser tiruan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sambungKabar } from '../publik/js/kabel.js';

const MENIT = 60_000;
const UMUM = { nama: 'Bus 2', jam: 1, siaran: null };
const tenang = () => new Promise((r) => { setImmediate(r); });

async function siapkan(uji, { kunci, mati = false, tanpaWs = mati } = {}) {
  uji.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const t = { sambungan: [], kabar: [], tanya: [], mati };
  Object.assign(globalThis, {
    location: { origin: 'https://contoh.id' },
    document: Object.assign(new EventTarget(), { hidden: false }),
    addEventListener() {},
    fetch: async () => { t.tanya.push(Date.now()); if (t.mati) throw new Error('putus'); return { json: async () => UMUM }; },
    WebSocket: class {
      constructor(alamat) {
        Object.assign(this, { alamat, readyState: 0, dikirim: [] });
        t.sambungan.push(this);
        if (tanpaWs) setImmediate(() => this.onclose({ code: 1006 }));
      }
      send(x) { this.dikirim.push(x); }
      close() { this.readyState = 3; }
      buka() { this.readyState = 1; this.onopen(); }
      terima(x) { this.onmessage({ data: JSON.stringify(x) }); }
      putus(code) { this.readyState = 3; this.onclose({ code }); }
    },
  });
  t.maju = async (ms) => { for (let i = 0; i < ms; i += 1_000) { uji.mock.timers.tick(1_000); await tenang(); } };
  t.kabel = sambungKabar('48291307', { kunci, saat: (d) => t.kabar.push(d.galat || 'ok') });
  await tenang();
  return t;
}

test('perintah pemandu baru dikirim setelah server menerima kuncinya', async (uji) => {
  const t = await siapkan(uji, { kunci: 'rahasia' });
  const [a] = t.sambungan;
  assert.equal(a.alamat, 'wss://contoh.id/api/ruang/48291307/ws');
  assert.equal(t.kabel.kirim({ bisu: true }), false, 'belum tersambung');
  a.buka();
  a.terima(UMUM);
  assert.equal(t.kabel.kirim({ bisu: true }), false, 'kuncinya belum dijawab');
  a.terima({ ...UMUM, pendengar: 0 });
  assert.equal(t.kabel.kirim({ bisu: true }), true);
  assert.deepEqual(a.dikirim, ['{"kunci":"rahasia"}', '{"bisu":true}']);

  // Diputus karena terlalu rapat: menyambung lagi sendiri, dan kuncinya diperiksa ulang.
  a.putus(1013);
  await t.maju(2_000);
  assert.equal(t.sambungan.length, 2);
  t.sambungan[1].buka();
  assert.equal(t.kabel.kirim({ bisu: true }), false);
  assert.ok(!t.kabar.includes('kunci'));
});

test('kunci disebut salah hanya kalau server menolaknya sebelum pernah menerima', async (uji) => {
  const t = await siapkan(uji, { kunci: 'rahasia' });
  t.sambungan[0].buka();
  t.sambungan[0].terima({ ...UMUM, pendengar: 0 });
  t.sambungan[0].putus(1008);
  await t.maju(2_000);
  assert.ok(!t.kabar.includes('kunci'));
  t.sambungan[1].buka();
  t.sambungan[1].putus(1008);
  assert.equal(t.kabar.at(-1), 'kunci');
  await t.maju(MENIT);
  assert.equal(t.sambungan.length, 2, 'tidak mencoba lagi');
});

test('ruang yang dihapus server tidak dicari lagi', async (uji) => {
  const t = await siapkan(uji);
  t.sambungan[0].buka();
  assert.deepEqual(t.sambungan[0].dikirim, [], 'pendengar tidak mengirim apa pun');
  t.sambungan[0].putus(4404);
  assert.equal(t.kabar.at(-1), 'tidak-ada');
  await t.maju(MENIT);
  assert.equal(t.sambungan.length, 1);
});

test('selama suara tidak masuk, server ditanya paling cepat tiap 3 detik, dan sambungan mati tetap cepat ketahuan', async (uji) => {
  const t = await siapkan(uji);
  const [a] = t.sambungan;
  const detik = async (n, dijawab) => {
    for (let i = 0; i < n * 4; i += 1) {
      const lama = a.dikirim.length;
      t.kabel.periksa();
      if (dijawab && a.dikirim.length > lama) a.onmessage({ data: 'pong' });
      uji.mock.timers.tick(250);
      await tenang();
    }
  };
  a.buka();
  a.terima(UMUM);
  await detik(30, true);
  assert.ok(a.dikirim.length >= 8 && a.dikirim.length <= 10, `${a.dikirim.length} pertanyaan dalam 30 detik`);
  assert.equal(t.sambungan.length, 1);
  await detik(10, false);
  assert.equal(t.sambungan.length, 2, 'sambungan yang diam diganti');
  t.sambungan[1].putus(4404);
});

test('WebSocket ditahan jaringan tetapi HTTP sehat: ruang tetap ditanya tiap belasan detik, tidak pernah dijarangkan', async (uji) => {
  const t = await siapkan(uji, { tanpaWs: true });
  await t.maju(60 * MENIT);
  const terlama = () => Math.max(...t.tanya.slice(1).map((x, i) => x - t.tanya[i])) / 1000;
  assert.ok(terlama() <= 20, `jeda terlama ${terlama()} detik`);
  assert.ok(t.tanya.length <= 320, `${t.tanya.length} pertanyaan dalam satu jam`);
  // Internet yang hilang sebentar juga belum membuatnya jarang.
  t.mati = true;
  await t.maju(5 * MENIT);
  t.mati = false;
  await t.maju(MENIT);
  assert.ok(terlama() <= 20, `jeda terlama ${terlama()} detik setelah internet sempat hilang`);
  t.sambungan.at(-1).putus(4404);
});

test('server yang mati tidak diserbu halaman yang terlupa, tetapi layar yang menyala mencoba saat itu juga', async (uji) => {
  const t = await siapkan(uji, { mati: true });
  await t.maju(15 * MENIT);
  const awal = t.sambungan.length;
  assert.ok(awal >= 35 && awal <= 60, String(awal));
  await t.maju(120 * MENIT);
  assert.ok(t.sambungan.length - awal <= 25, String(t.sambungan.length - awal));
  const kini = t.sambungan.length;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(t.sambungan.length, kini + 1);
  t.sambungan.at(-1).putus(4404); // berhenti mencoba, supaya prosesnya bisa selesai
});

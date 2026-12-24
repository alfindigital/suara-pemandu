// Penjaga layar pemandu dan laporan layar pendengar, diambil dari halamannya lalu dijalankan dengan browser tiruan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { laporanLayar } from '../publik/js/hitung.js';

const [pandu, dengar] = ['pandu', 'dengar'].map((x) => readFileSync(new URL(`../publik/js/${x}.js`, import.meta.url), 'utf8'));
const fungsi = (nama, sumber = pandu) => new RegExp(`\\n((?:async )?function ${nama}\\(\\) \\{[\\s\\S]*?\\n\\})\\n`).exec(sumber)[1];
const beres = () => new Promise((r) => { setImmediate(r); });

function siapkan() {
  const antre = [];
  const dipegang = new Set();
  const beri = () => {
    const k = { released: false, async release() { k.released = true; dipegang.delete(k); } };
    dipegang.add(k);
    antre.shift().ok(k);
    return beres();
  };
  const tolak = () => { antre.shift().no(new Error('NotAllowedError')); return beres(); };
  const navigator = { wakeLock: { request: () => new Promise((ok, no) => { antre.push({ ok, no }); }) } };
  const s = { tahap: 'siar' };
  const isi = `let layarNyala = null;\n${fungsi('jagaLayar')}\n${fungsi('lepasLayar')}\nreturn { jagaLayar, lepasLayar };`;
  return { ...new Function('navigator', 'document', 's', isi)(navigator, { hidden: false }, s), s, antre, dipegang, beri, tolak };
}

test('layar pemandu dipegang satu kali, dan selalu dilepas sesudah siaran berakhir', async () => {
  // Dua ketukan sebelum browser menjawab yang pertama.
  const a = siapkan();
  a.jagaLayar();
  a.jagaLayar();
  await a.beri();
  await a.beri();
  assert.equal(a.dipegang.size, 1);
  a.jagaLayar();
  assert.equal(a.antre.length, 0, 'sudah dipegang, jadi tidak diminta lagi');
  a.s.tahap = 'diam';
  a.lepasLayar();
  assert.equal(a.dipegang.size, 0);

  // Siaran berakhir sebelum browser menjawab.
  const b = siapkan();
  b.jagaLayar();
  b.s.tahap = 'diam';
  b.lepasLayar();
  await b.beri();
  assert.equal(b.dipegang.size, 0);

  // Permintaan yang ditolak tidak melepas yang sudah dipegang.
  const c = siapkan();
  c.jagaLayar();
  c.jagaLayar();
  await c.beri();
  await c.tolak();
  assert.equal(c.dipegang.size, 1);
  c.s.tahap = 'diam';
  c.lepasLayar();
  assert.equal(c.dipegang.size, 0);
});

test('layar pemandu diminta lagi sesudah dilepas sistem', async () => {
  const a = siapkan();
  a.jagaLayar();
  await a.beri();
  for (const k of a.dipegang) k.release(); // pemandu pindah ke aplikasi lain
  a.jagaLayar();
  assert.equal(a.antre.length, 1);
  await a.beri();
  assert.equal(a.dipegang.size, 1);
});

test('laporan layar pendengar menghitung detik yang dibunyikan, bukan hanya yang datang', async () => {
  const saatLayar = /\ndocument\.addEventListener\('visibilitychange', (\(\) => \{[\s\S]*?\n\})\);\n/.exec(dengar)[1];
  const laporan = async (dijedaDi) => {
    let detik = 0;
    let bangun = Infinity;
    const teks = [];
    const nama = {
      s: { tahap: 'dengar', ruang: { siaran: {} } }, suara: { total: () => 500 + detik, catat() {} }, pc: {}, bedaJam: 0, document: { hidden: true }, Date: { now: () => detik * 1_000 },
      pemutar: { detik: () => 300 + Math.min(detik, dijedaDi) + Math.max(0, detik - bangun), bangunkan() { bangun = detik; } },
      ukur: async () => { detik += 3; return { nyata: 0 }; }, // selama ditunggu, suaranya sudah berbunyi lagi
      kabel: { tanya: async () => {} }, catat() {}, lapor: (t) => teks.push(t), laporanLayar,
    };
    const kejadian = new Function(...Object.keys(nama), `let mati = null;\n${fungsi('laporkanLayar', dengar)}\nreturn ${saatLayar};`)(...Object.values(nama));
    kejadian();
    detik = 40;
    nama.document.hidden = false;
    kejadian();
    await beres();
    assert.equal(bangun, 40, 'pemutarnya harus dibangunkan');
    return teks.join();
  };
  assert.equal(await laporan(Infinity), 'Tadi layar mati 40 detik. Suara tetap masuk selama itu.');
  assert.match(await laporan(5), /^Tadi layar mati 40 detik, tetapi suara hanya masuk 5 detik\. /);
});

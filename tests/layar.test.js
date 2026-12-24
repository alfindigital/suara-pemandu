// Penjaga layar pemandu, diambil dari pandu.js lalu dijalankan dengan browser tiruan yang jawabannya bisa ditunda.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sumber = readFileSync(new URL('../publik/js/pandu.js', import.meta.url), 'utf8');
const fungsi = (nama) => new RegExp(`\\n((?:async )?function ${nama}\\(\\) \\{[\\s\\S]*?\\n\\})\\n`).exec(sumber)[1];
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

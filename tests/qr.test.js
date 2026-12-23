// Acuan di berkas ini dibuat dengan pemeriksa terpisah (Python) yang membaca kotaknya kembali menurut standar QR:
// pola tetap, keterangan format, isi data, dan koreksi galat Reed-Solomon. Kamera OpenCV juga membacanya.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { jalurQr, kotakQr } from '../publik/js/qr.js';

const teksKotak = (t) => kotakQr(t).map((b) => b.join('')).join('\n');
const sidik = (t) => createHash('sha256').update(t).digest('hex');

test('kotak QR sama dengan acuan yang sudah dibaca ulang', () => {
  assert.equal(teksKotak('https://a.id/d/#123456').split('\n')[3], '1011101010111101101011101');
  assert.equal(sidik(teksKotak('https://a.id/d/#123456')), 'ac479d92540a1282f672554db21d95a8c0b48ff3b5aaaaa56a14c7c55745ff21');
  assert.equal(sidik(teksKotak('https://suara-pemandu.toolsbisnis.tech/d/#482913')), '96aa3b00e3d686b6c1f1e0da3a1ec8019844e9dea6797fdfb0deaf8882fb3ea9');
});

test('ukuran mengikuti panjang teks sampai 106 byte, lebih dari itu ditolak', () => {
  for (const [byte, sisi] of [[1, 21], [14, 21], [15, 25], [26, 25], [27, 29], [42, 29], [62, 33], [84, 37], [106, 41]]) assert.equal(kotakQr('x'.repeat(byte)).length, sisi, `${byte} byte`);
  assert.throws(() => kotakQr('x'.repeat(107)), /terlalu panjang/);
  assert.equal(kotakQr('é'.repeat(8)).length, 25, 'dihitung per byte, bukan per huruf');
});

test('jalur SVG menggambar kotak yang sama, dengan pinggir putih 4 kotak', () => {
  const m = kotakQr('https://a.id/d/#123456');
  const { sisi, d } = jalurQr('https://a.id/d/#123456');
  const ulang = Array.from({ length: sisi }, () => Array(sisi).fill(0));
  const bagian = [...d.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)];
  assert.equal(bagian.map((x) => x[0]).join(''), d);
  for (const [, x, y, n, balik] of bagian) {
    assert.equal(n, balik);
    for (let i = 0; i < Number(n); i += 1) ulang[Number(y)][Number(x) + i] += 1;
  }
  const harap = ulang.map((baris, y) => baris.map((_, x) => m[y - 4]?.[x - 4] ?? 0));
  assert.deepEqual(ulang, harap);
  assert.equal(sisi, m.length + 8);
});

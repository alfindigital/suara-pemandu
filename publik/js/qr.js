// Pembuat kode QR kecil: mode byte, koreksi tingkat M, versi 1 sampai 6 (paling panjang 106 byte).
// Hasilnya dicocokkan dengan pembuat QR lain di tests/qr.test.js.

const BLOK = [null, [1, 16, 10], [1, 28, 16], [1, 44, 26], [2, 32, 18], [2, 43, 24], [4, 27, 16]]; // [blok, data, koreksi] per versi

const PANGKAT = [];
const LOG = [];
for (let i = 0, x = 1; i < 255; i += 1) {
  PANGKAT[i] = x;
  LOG[x] = i;
  x = (x * 2) ^ (x > 127 ? 0x11d : 0);
}
const kali = (a, b) => (a && b ? PANGKAT[(LOG[a] + LOG[b]) % 255] : 0);

function koreksi(data, n) {
  let g = [1];
  for (let i = 0; i < n; i += 1) g = [...g, 0].map((c, j) => c ^ (j ? kali(g[j - 1], PANGKAT[i]) : 0));
  const sisa = [...data, ...Array(n).fill(0)];
  for (let i = 0; i < data.length; i += 1) {
    const f = sisa[i];
    g.forEach((c, j) => { sisa[i + j] ^= kali(c, f); });
  }
  return sisa.slice(data.length);
}

function susunan(byte, versi) {
  const [blok, data, eks] = BLOK[versi];
  const bit = [0, 1, 0, 0];
  const tambah = (n) => { for (let i = 7; i >= 0; i -= 1) bit.push((n >> i) & 1); };
  tambah(byte.length);
  byte.forEach(tambah);
  bit.push(0, 0, 0, 0);
  for (let i = 0; bit.length < blok * data * 8; i += 1) tambah(i % 2 ? 0x11 : 0xec);
  const isi = Array.from({ length: blok * data }, (_, i) => bit.slice(i * 8, i * 8 + 8).reduce((a, b) => a * 2 + b, 0));
  const bagian = Array.from({ length: blok }, (_, i) => isi.slice(i * data, (i + 1) * data));
  const ekor = bagian.map((b) => koreksi(b, eks));
  const jalin = (daftar, n) => Array.from({ length: n }, (_, i) => daftar.map((b) => b[i])).flat();
  return [...jalin(bagian, data), ...jalin(ekor, eks)];
}

const TOPENG = [
  (x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3),
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
];

function kerangka(versi) {
  const n = 17 + 4 * versi;
  const m = Array.from({ length: n }, () => Array(n).fill(null));
  const kotak = (cx, cy, r) => {
    for (let y = -r; y <= r; y += 1) for (let x = -r; x <= r; x += 1) {
      const jarak = Math.max(Math.abs(x), Math.abs(y));
      if (m[cy + y] && m[cy + y][cx + x] !== undefined) m[cy + y][cx + x] = jarak === 4 || jarak === (r === 2 ? 1 : 2) ? 0 : 1;
    }
  };
  for (let i = 0; i < n; i += 1) { m[6][i] = (i + 1) % 2; m[i][6] = (i + 1) % 2; }
  kotak(3, 3, 4);
  kotak(n - 4, 3, 4);
  kotak(3, n - 4, 4);
  if (versi > 1) kotak(n - 7, n - 7, 2);
  // Tempat keterangan format dipesan dulu, diisi belakangan.
  for (let i = 0; i < 9; i += 1) { m[8][i] ??= 0; m[i][8] ??= 0; }
  for (let i = 0; i < 8; i += 1) { m[8][n - 1 - i] ??= 0; m[n - 1 - i][8] ??= 0; }
  return m;
}

function isiData(m, kata) {
  const n = m.length;
  const bebas = m.map((baris) => baris.map((v) => v === null));
  let i = 0;
  for (let kanan = n - 1, naik = true; kanan > 0; kanan -= 2, naik = !naik) {
    if (kanan === 6) kanan = 5;
    for (let k = 0; k < n; k += 1) {
      const y = naik ? n - 1 - k : k;
      for (const x of [kanan, kanan - 1]) {
        if (!bebas[y][x]) continue;
        m[y][x] = ((kata[i >> 3] ?? 0) >> (7 - (i & 7))) & 1;
        i += 1;
      }
    }
  }
  return bebas;
}

function tulisFormat(m, topeng) {
  const n = m.length;
  let sisa = topeng;
  for (let i = 0; i < 10; i += 1) sisa = (sisa << 1) ^ ((sisa >> 9) * 0x537);
  const f = ((topeng << 10) | sisa) ^ 0x5412;
  const b = (i) => (f >> i) & 1;
  for (let i = 0; i < 6; i += 1) { m[i][8] = b(i); m[8][5 - i] = b(i + 9); }
  m[7][8] = b(6);
  m[8][8] = b(7);
  m[8][7] = b(8);
  for (let i = 0; i < 8; i += 1) m[8][n - 1 - i] = b(i);
  for (let i = 8; i < 15; i += 1) m[n - 15 + i][8] = b(i);
  m[n - 8][8] = 1;
}

function denda(m) {
  const n = m.length;
  const garis = [...m, ...m.map((_, x) => m.map((baris) => baris[x]))].map((g) => g.join(''));
  let d = 0;
  for (const g of garis) {
    for (const x of g.match(/0{5,}|1{5,}/g) || []) d += x.length - 2;
    for (let i = 0; i <= n - 11; i += 1) if (['10111010000', '00001011101'].includes(g.slice(i, i + 11))) d += 40;
  }
  for (let y = 1; y < n; y += 1) for (let x = 1; x < n; x += 1) {
    if (m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) d += 3;
  }
  const gelap = m.flat().reduce((a, b) => a + b, 0) / (n * n);
  return d + 10 * Math.floor(Math.abs(gelap * 100 - 50) / 5);
}

export function kotakQr(teks) {
  const byte = [...new TextEncoder().encode(teks)];
  const versi = BLOK.findIndex((b) => b && b[0] * b[1] - 2 >= byte.length);
  if (versi < 0) throw new Error('Teks terlalu panjang untuk kode QR ini');
  const dasar = kerangka(versi);
  const bebas = isiData(dasar, susunan(byte, versi));
  let terbaik = null;
  TOPENG.forEach((balik, nomor) => {
    const m = dasar.map((baris, y) => baris.map((v, x) => (bebas[y][x] && !balik(x, y) ? 1 - v : v)));
    tulisFormat(m, nomor);
    const nilai = denda(m);
    if (!terbaik || nilai < terbaik.nilai) terbaik = { m, nilai };
  });
  return terbaik.m;
}

// Jalur SVG: kotak gelap yang bersebelahan digabung. Pinggir putih 4 kotak adalah syarat supaya kamera mengenalinya.
export function jalurQr(teks) {
  const m = kotakQr(teks);
  const jalur = m.flatMap((baris, y) => [...baris.join('').matchAll(/1+/g)].map((g) => `M${g.index + 4} ${y + 4}h${g[0].length}v1h-${g[0].length}z`));
  return { sisi: m.length + 8, d: jalur.join('') };
}

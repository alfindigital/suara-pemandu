// Membuat ikon tanpa dependensi: payung pemandu dilihat dari atas, putih di atas merah jambu tua.
// Jalankan: npm run ikon
import { crc32, deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const folder = new URL('../publik/ikon/', import.meta.url);
mkdirSync(folder, { recursive: true });

const ALAS = [179, 16, 92];
const TERANG = [255, 255, 255];
const PUCAT = [240, 175, 205];
const JARI = 0.4; // ujung payung, dari lebar ikon
const LEKUK = 0.78; // titik tarik lengkung di antara dua ujung, dibanding jari-jari

function kepingan(jenis, data) {
  const panjang = Buffer.alloc(4);
  panjang.writeUInt32BE(data.length);
  const isi = Buffer.concat([Buffer.from(jenis), data]);
  const cek = Buffer.alloc(4);
  cek.writeUInt32BE(crc32(isi) >>> 0);
  return Buffer.concat([panjang, isi, cek]);
}

const SUDUT = Math.PI / 4;
// Di dalam satu bidang, tepi luarnya lengkung ke dalam. t dicari dari arah titik terhadap tengah bidang.
function tepi(arah) {
  const [ux, uy] = [Math.cos(SUDUT / 2), Math.sin(SUDUT / 2)];
  let [a, b] = [0, 1];
  for (let i = 0; i < 24; i += 1) {
    const t = (a + b) / 2;
    const x = (1 - t) ** 2 * ux + 2 * t * (1 - t) * LEKUK + t * t * ux;
    const y = -((1 - t) ** 2) * uy + t * t * uy;
    if (Math.atan2(y, x) < arah) a = t;
    else b = t;
  }
  const x = ((1 - a) ** 2 + a * a) * ux + 2 * a * (1 - a) * LEKUK;
  const y = (a * a - (1 - a) ** 2) * uy;
  return Math.hypot(x, y);
}

function warna(u, v) {
  const [x, y] = [u - 0.5, v - 0.5];
  const r = Math.hypot(x, y) / JARI;
  if (r > 1.001) return ALAS;
  const putar = (Math.atan2(y, x) + Math.PI * 2 + SUDUT / 2) % (Math.PI * 2);
  const bidang = Math.floor(putar / SUDUT);
  return r <= tepi((putar % SUDUT) - SUDUT / 2) ? (bidang % 2 ? PUCAT : TERANG) : ALAS;
}

function png(sisi) {
  const HALUS = 4;
  const mentah = Buffer.alloc((sisi * 3 + 1) * sisi);
  for (let y = 0; y < sisi; y += 1) {
    for (let x = 0; x < sisi; x += 1) {
      const jumlah = [0, 0, 0];
      for (let i = 0; i < HALUS * HALUS; i += 1) {
        const c = warna((x + ((i % HALUS) + 0.5) / HALUS) / sisi, (y + (Math.floor(i / HALUS) + 0.5) / HALUS) / sisi);
        for (let k = 0; k < 3; k += 1) jumlah[k] += c[k];
      }
      for (let k = 0; k < 3; k += 1) mentah[y * (sisi * 3 + 1) + 1 + x * 3 + k] = Math.round(jumlah[k] / (HALUS * HALUS));
    }
  }
  const kepala = Buffer.alloc(13);
  kepala.writeUInt32BE(sisi, 0);
  kepala.writeUInt32BE(sisi, 4);
  kepala[8] = 8;
  kepala[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), kepingan('IHDR', kepala), kepingan('IDAT', deflateSync(mentah, { level: 9 })), kepingan('IEND', Buffer.alloc(0))]);
}

function svg() {
  const p = (r, a) => `${(50 + r * Math.cos(a)).toFixed(1)} ${(50 + r * Math.sin(a)).toFixed(1)}`;
  const hex = (c) => `#${c.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  const bidang = Array.from({ length: 8 }, (_, i) => {
    const a = i * SUDUT - SUDUT / 2;
    return `<path fill="${hex(i % 2 ? PUCAT : TERANG)}" d="M50 50L${p(40, a)}Q${p(40 * LEKUK, a + SUDUT / 2)} ${p(40, a + SUDUT)}Z"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="18" fill="${hex(ALAS)}"/>${bidang.join('')}</svg>\n`;
}

for (const sisi of [32, 180, 512]) writeFileSync(new URL(`ikon-${sisi}.png`, folder), png(sisi));
writeFileSync(new URL('ikon.svg', folder), svg());
console.log('ikon ditulis di publik/ikon');

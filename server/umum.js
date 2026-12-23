const KEPALA = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
export const json = (isi, status = 200) => new Response(JSON.stringify(isi), { status, headers: KEPALA });

export function acak(byte) {
  const b = crypto.getRandomValues(new Uint8Array(byte));
  return btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

// Delapan angka, 90 juta kemungkinan, semua sama peluangnya. Sisa di atas kelipatan 90 juta dibuang supaya tidak berat sebelah.
export function kodeAcak(ambil = () => crypto.getRandomValues(new Uint32Array(1))[0]) {
  let n;
  do n = ambil(); while (n >= 4_230_000_000);
  return String(10_000_000 + (n % 90_000_000));
}

export async function sidik(teks) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(teks)));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// Lamanya sama untuk isi apa pun, jadi waktu jawab tidak membocorkan bagian yang sudah benar.
export function samaSidik(a, b) {
  let beda = a.length ^ b.length;
  for (let i = 0; i < a.length; i += 1) beda |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return beda === 0;
}

export async function samaSandi(diberi, asli) {
  return typeof diberi === 'string' && diberi.length <= 200 && samaSidik(await sidik(diberi), await sidik(asli));
}

// Karakter kendali dan pembalik arah tulisan dibuang supaya nama tidak bisa menyamar.
export function rapikanNama(nama) {
  if (typeof nama !== 'string') return '';
  const bersih = nama.replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...bersih].slice(0, 60).join('').trim();
}

// Satu rumah IPv6 biasanya memegang satu blok /64, jadi dihitung sebagai satu alamat.
export function kunciIp(ip) {
  if (!ip) return 'tanpa-alamat';
  if (!ip.includes(':')) return ip;
  const [kiri, kanan] = ip.toLowerCase().split('::');
  const a = kiri ? kiri.split(':') : [];
  const b = kanan ? kanan.split(':') : [];
  const penuh = ip.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return penuh.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':');
}

// Menjalankan pekerjaan atas daftar, paling banyak `lebar` sekaligus.
export async function beberapa(daftar, lebar, kerja) {
  const antre = [...daftar];
  await Promise.all(Array.from({ length: Math.min(lebar, antre.length) }, async () => {
    while (antre.length) await kerja(antre.shift());
  }));
}

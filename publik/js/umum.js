// Alat kecil bersama: elemen halaman, panggilan ke server, dan catatan di HP ini.

export const $ = (id) => document.getElementById(id);
export const tidur = (ms) => new Promise((r) => { setTimeout(r, ms); });

// Hanya ditulis kalau berubah, supaya pembaca layar tidak mengulang kalimat yang sama.
export function tulis(el, teks) {
  if (el.textContent !== teks) el.textContent = teks;
}

export function tampil(el, ya) {
  if (el.hidden === !!ya) el.hidden = !ya;
}

// Selalu menjawab dengan objek. Gangguan apa pun menjadi { galat }, jadi pemanggil tidak perlu menangkap galat.
export async function api(jalur, isi, kunci) {
  const pemutus = new AbortController();
  const waktu = setTimeout(() => pemutus.abort(), 15_000);
  try {
    const jawab = await fetch(`/api${jalur}`, {
      method: isi ? 'POST' : 'GET',
      headers: { ...(isi && { 'Content-Type': 'application/json' }), ...(kunci && { Authorization: `Bearer ${kunci}` }) },
      body: isi && JSON.stringify(isi),
      signal: pemutus.signal,
    });
    const d = await jawab.json().catch(() => null);
    return d && typeof d === 'object' ? d : { galat: 'server' };
  } catch {
    return { galat: 'jaringan' };
  } finally {
    clearTimeout(waktu);
  }
}

// Penyimpanan browser bisa ditolak, misalnya di mode samaran. Aplikasi tetap jalan tanpa catatan.
export function ambil(tempat, nama, bawaan) {
  try {
    return JSON.parse(window[tempat].getItem(nama)) ?? bawaan;
  } catch {
    return bawaan;
  }
}

export function simpan(tempat, nama, isi) {
  try {
    if (isi === null) window[tempat].removeItem(nama);
    else window[tempat].setItem(nama, JSON.stringify(isi));
    return true;
  } catch {
    return false;
  }
}

// Kunci pemandu hanya ada di HP pembuat ruang. Server hanya menyimpan sidiknya.
export function ruangKu(kini = Date.now()) {
  const daftar = ambil('localStorage', 'ruang', []);
  return Array.isArray(daftar) ? daftar.filter((r) => r && r.kode && r.kunci && r.habis > kini) : [];
}

export function catatRuang(ruang) {
  return simpan('localStorage', 'ruang', [ruang, ...ruangKu().filter((r) => r.kode !== ruang.kode)].slice(0, 50));
}

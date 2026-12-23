// Halaman depan: membuat ruang, masuk dengan kode, dan batas situs.
import { $, api, catatRuang, ruangKu, tampil, tulis } from './umum.js';
import { kalimatGalat, kodeDari, lama, linkDengar, linkPindah, tulisKode } from './hitung.js';

function galat(id, teks) {
  tulis($(id), teks);
  tampil($(id), !!teks);
}

$('buat').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nama = $('namaRuang').value.trim();
  galat('galatBuat', nama ? '' : kalimatGalat('nama'));
  if (!nama) {
    $('namaRuang').focus();
    return;
  }
  $('tombolBuat').disabled = true;
  tulis($('tombolBuat'), 'Membuat ruang');
  const d = await api('/ruang', { nama, sandi: $('sandi').value });
  $('tombolBuat').disabled = false;
  tulis($('tombolBuat'), 'Buat ruang');
  if (d.galat) {
    galat('galatBuat', kalimatGalat(d.galat, d.pesan));
    return;
  }
  // Kalau browser menolak menyimpan, kuncinya dititipkan di alamat halaman pemandu.
  const tersimpan = catatRuang({ kode: d.kode, kunci: d.kunci, nama, habis: d.habis });
  location.assign(tersimpan ? `/pandu/#${d.kode}` : linkPindah('', d.kode, d.kunci));
});

$('masuk').addEventListener('submit', (e) => {
  e.preventDefault();
  const kode = kodeDari($('isiKode').value);
  galat('galatKode', kode ? '' : 'Kodenya 8 angka, misalnya 4829 1307.');
  if (kode) location.assign(linkDengar('', kode));
});

function gambarRuang() {
  const daftar = ruangKu();
  $('ruangku').replaceChildren(...daftar.map((r) => {
    const baris = document.createElement('li');
    const tautan = document.createElement('a');
    const kode = document.createElement('span');
    tautan.href = `/pandu/#${r.kode}`;
    tautan.textContent = r.nama || 'Ruang rombongan';
    kode.textContent = tulisKode(r.kode);
    tautan.append(kode);
    baris.append(tautan);
    return baris;
  }));
  tampil($('milik'), daftar.length > 0);
}

async function muatBatas() {
  const b = await api('/batas');
  if (b.galat) {
    galat('galatBatas', kalimatGalat(b.galat, b.pesan));
    return;
  }
  tampil($('barisSandi'), !b.terbuka);
  if (!b.siap) galat('galatBuat', kalimatGalat('belum-dipasang'));
  const jam = Math.min(b.jam, Math.ceil(b.terpakai / 3600));
  tulis($('bPendengar'), `${b.pendengar} orang`);
  tulis($('bMenit'), lama(b.menit * 60));
  tulis($('bHari'), `${b.hari} hari`);
  tulis($('bJam'), `${jam.toLocaleString('id-ID')} dari ${b.jam.toLocaleString('id-ID')} jam`);
  tampil($('tabelBatas'), true);
}

gambarRuang();
muatBatas();
// Tombol baru aktif setelah skrip siap. Di jaringan lambat, ketukan yang terlalu cepat akan hilang begitu saja.
$('tombolBuat').disabled = false;
$('tombolMasuk').disabled = false;
addEventListener('pageshow', (e) => { if (e.persisted) gambarRuang(); });

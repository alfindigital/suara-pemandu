// Hitungan dan kalimat. Tidak menyentuh halaman, jadi semuanya diperiksa di tests/hitung.test.js.

export const HILANG = 4_000; // pemandu yang tidak tersambung selama ini mulai menyambung lagi
export const SENYAP = 6_000; // pemandu tidak mengirim paket selama ini dianggap putus
export const BATAS_TUNGGU = 60 * 60_000; // pendengar berhenti menunggu supaya baterai tidak terkuras

// Menerima 8 angka, 8 angka berspasi, atau link rombongan yang ditempel utuh.
export function kodeDari(teks) {
  const t = String(teks ?? '');
  const angka = t.slice(t.lastIndexOf('#') + 1).replace(/[\s.-]/g, '');
  return /^[1-9]\d{7}$/.test(angka) ? angka : '';
}

export function bacaPandu(pagar) {
  const m = /^#([1-9]\d{7})(?:\.([\w-]{32}))?$/.exec(pagar);
  return m ? { kode: m[1], kunci: m[2] || '' } : null;
}

export const linkDengar = (asal, kode) => `${asal}/d/#${kode}`;
export const linkPindah = (asal, kode, kunci) => `${asal}/pandu/#${kode}.${kunci}`;
export const tulisKode = (kode) => `${kode.slice(0, 4)} ${kode.slice(4)}`;

const dua = (n) => String(n).padStart(2, '0');

export function hitungan(detik) {
  const d = Math.max(0, Math.floor(detik));
  const [j, m, s] = [Math.floor(d / 3600), Math.floor(d / 60) % 60, d % 60];
  return j ? `${j}:${dua(m)}:${dua(s)}` : `${m}:${dua(s)}`;
}

export function lama(detik) {
  const d = Math.max(0, Math.round(detik));
  const bagian = [[Math.floor(d / 3600), 'jam'], [Math.floor(d / 60) % 60, 'menit'], [d % 60, 'detik']].filter(([n]) => n);
  return bagian.slice(0, 2).map(([n, satuan]) => `${n} ${satuan}`).join(' ') || '0 detik';
}

export function jamDinding(ms) {
  const t = new Date(ms);
  return `${dua(t.getHours())}.${dua(t.getMinutes())}`;
}

// Jeda sebelum mencoba lagi: 1, 2, 4, 8, lalu 15 detik. Diacak sedikit supaya satu rombongan tidak menyerbu bersamaan.
export const jeda = (ke, acak = Math.random) => Math.min(15_000, 1_000 * 2 ** (ke - 1)) * (0.8 + 0.4 * acak());

// Kabar ruang yang gagal 40 kali berturut-turut (sekitar 10 menit) cukup dicoba tiap 5 menit, supaya halaman yang
// terlupa tidak menghabiskan jatah harian server. Layar yang menyala atau internet yang kembali mencoba saat itu juga.
export const jedaKabar = (ke, acak) => (ke > 40 ? 300_000 : jeda(ke, acak));

// Benar kalau sudah 60 menit tanpa siaran. Siaran yang masih ada mengembalikan hitungan ke nol, juga saat pemandunya
// terputus. Waktu HP tertidur tidak dihitung, supaya begitu bangun halaman masih sempat mendengar kabar terbaru.
export function penunggu() {
  let lewat = 0;
  let tik = 0;
  return (adaSiaran, kini) => {
    lewat = adaSiaran ? 0 : lewat + Math.min(kini - tik, 65_000);
    tik = kini;
    return lewat > BATAS_TUNGGU;
  };
}

// Siaran tidak pernah melewati batas waktunya. Tanpa internet kabar berakhirnya tidak sampai, jadi halaman mencatatnya sendiri.
export function akhiriYangLewat(ruang, kini) {
  const h = ruang.siaran;
  return h && kini >= h.habis ? { ...ruang, siaran: null, akhir: { sebab: 'waktu', jam: h.habis } } : ruang;
}

// Keras suara menjadi 0 sampai 8 bidang payung. Satu bidang 5 dB, mulai dari bisikan (-54 dB).
export function bidang(energi, durasi) {
  if (!(energi > 0) || !(durasi > 0)) return 0;
  const db = 10 * Math.log10(energi / durasi);
  return Math.max(0, Math.min(8, Math.round((db + 54) / 5)));
}

// Menjumlah detik suara melewati sambungan ulang. Penghitung browser mulai dari nol di setiap sambungan baru.
export function pencatat() {
  let dasar = 0;
  let kini = 0;
  return {
    catat(n) { kini = Math.max(kini, n); },
    baru() { dasar += kini; kini = 0; },
    total: () => dasar + kini,
  };
}

// Dibandingkan: berapa lama layar mati, dan berapa detik suara yang benar-benar lewat selama itu.
export function laporanLayar(mati, lewat, siapa = 'Suara') {
  if (mati < 30) return null;
  const sampai = Math.min(mati, Math.max(0, lewat));
  const baik = sampai >= mati * 0.95;
  const kerja = siapa === 'Suara' ? 'masuk' : 'merekam';
  return {
    baik,
    teks: baik
      ? `Tadi layar mati ${lama(mati)}. ${siapa} tetap ${kerja} selama itu.`
      : `Tadi layar mati ${lama(mati)}, tetapi ${siapa.toLowerCase()} hanya ${kerja} ${lama(sampai)}.`,
  };
}

const UDP_DITAHAN = 'Jaringan ini mungkin menahan panggilan suara. Kalau memakai Wi-Fi, pindah ke data seluler.';
const GALAT = {
  nama: 'Isi nama rombongan dulu.',
  sandi: 'Sandi pemandu salah.',
  'belum-dibuka': 'Situs ini belum menetapkan sandi pemandu. Pemilik situs perlu mengisi SANDI_PEMANDU, minimal 12 karakter.',
  'belum-dipasang': 'Situs ini belum disetel. Pemilik situs perlu mengisi REALTIME_APP_ID dan REALTIME_APP_SECRET.',
  laju: 'Terlalu banyak percobaan dari jaringan ini. Tunggu satu menit, lalu coba lagi.',
  jaringan: 'Tidak tersambung ke server. Cek internet HP ini, lalu coba lagi.',
  'tidak-tersambung': UDP_DITAHAN,
};
export const kalimatGalat = (galat, pesan) => (galat === 'pengaturan' && pesan ? `Pengaturan server salah: ${pesan}.` : GALAT[galat] || 'Server sedang bermasalah. Coba lagi sebentar.');

const layar = (kata, judul, rinci, tombol, masalah = false) => ({ kata, judul, rinci, tombol, masalah });

// Yang dilihat pendengar. Setiap keadaan punya kata, judul, dan langkah berikutnya.
export function layarDengar({ ruang, ingin, tahap, pernah, galat, tertahan, sepi, bosan }) {
  if (ruang?.galat === 'tanpa-kode') return layar('Kode', 'Masuk ke ruang', 'Ketik 8 angka dari pemandu, atau buka link yang dibagikannya.', '');
  if (galat === 'tanpa-rtc') return layar('Gagal', 'Browser ini tidak bisa memutar siaran', 'Buka link yang sama di Chrome atau Safari versi terbaru.', '', true);
  if (ruang?.galat === 'tidak-ada') return layar('Tidak ada', 'Ruang ini tidak ada', 'Cek lagi kodenya, atau minta link baru ke pemandu.', '', true);
  if (!ruang) {
    return galat === 'jaringan'
      ? layar('Putus', 'Tidak ada internet', 'Nyalakan data seluler atau Wi-Fi. Halaman ini mencoba lagi sendiri.', '', true)
      : layar('Tunggu', 'Membuka ruang', 'Sebentar.', '');
  }
  const s = ruang.siaran;
  if (!ingin) {
    if (galat === 'kuota') return layar('Habis', 'Jatah mendengar situs ini habis', 'Kabari pemandu. Pemilik situs perlu menambah jatahnya.', 'dengar', true);
    if (s) return layar('Siaran', 'Pemandu sedang siaran', 'Pakai earphone, lalu tekan Dengarkan.', 'dengar');
    if (bosan) return layar('Berhenti', 'Berhenti menunggu', 'Sudah 60 menit tanpa siaran. Tekan Dengarkan untuk menunggu lagi.', 'dengar');
    if (ruang.akhir) return layar('Selesai', 'Siaran sudah selesai', `Berakhir pukul ${jamDinding(ruang.akhir.jam)}. Tekan Dengarkan kalau pemandu akan mulai lagi.`, 'dengar');
    return layar('Belum', 'Pemandu belum mulai', 'Tekan Dengarkan dari sekarang. Suara masuk sendiri begitu pemandu bicara.', 'dengar');
  }
  if (tertahan) return layar('Tertahan', 'Suara tertahan di HP ini', 'Biasanya karena telepon masuk atau aplikasi lain. Tekan Bunyikan lagi.', 'bunyikan', true);
  if (s?.putus) return layar('Tunggu', 'Suara pemandu terputus', 'Pemandu sedang menyambung lagi. Tunggu saja, tidak perlu menekan apa pun.', 'berhenti', true);
  if (tahap === 'dengar' && s) {
    // Beberapa detik pertama belum ketahuan pihak mana yang putus, jadi tidak ditebak.
    if (sepi) return layar('Tunggu', 'Suara terputus', 'Bisa dari sinyal pemandu atau sinyal HP ini. Suara masuk lagi sendiri.', 'berhenti', true);
    if (s.bisu) return layar('Jeda', 'Pemandu mematikan mikrofon sebentar', 'Suara masuk lagi begitu mikrofonnya dibuka.', 'berhenti');
    return layar('Masuk', 'Suara masuk', 'Coba kunci layar sekarang. Kalau suaranya berhenti, lihat caranya di bawah.', 'berhenti');
  }
  if (galat === 'jaringan') return layar('Putus', 'Tidak ada internet', 'Nyalakan data seluler atau Wi-Fi. Suara menyambung lagi sendiri.', 'berhenti', true);
  if (galat === 'penuh') return layar('Penuh', 'Ruang ini penuh', `Batasnya ${ruang.batas.pendengar} pendengar. Halaman ini mencoba lagi sendiri tiap 20 detik.`, 'berhenti', true);
  if (galat === 'tidak-tersambung') return layar('Gagal', 'Belum tersambung', UDP_DITAHAN, 'berhenti', true);
  if (galat === 'laju') return layar('Tunggu', 'Terlalu banyak yang masuk bersamaan', 'Halaman ini mencoba lagi sendiri sebentar lagi.', 'berhenti', true);
  if (s) {
    return pernah
      ? layar('Sambung', 'Menyambung lagi', 'Tunggu saja, tidak perlu menekan apa pun.', 'berhenti', true)
      : layar('Sambung', 'Menyambungkan suara', 'Biasanya beberapa detik.', 'berhenti');
  }
  if (ruang.akhir) return layar('Selesai', 'Siaran selesai', 'Kalau pemandu mulai lagi dalam 60 menit, suara masuk sendiri selama halaman ini terbuka.', 'berhenti');
  return layar('Tunggu', 'Menunggu pemandu', 'Suara masuk sendiri begitu pemandu mulai. Jangan tutup halaman ini.', 'berhenti');
}

const BERHENTI = {
  pemandu: ['Selesai', 'Siaran selesai', 'Mikrofon sudah mati. Kamu bisa mulai lagi kapan saja.'],
  putus: ['Berhenti', 'Siaran dihentikan', 'HP ini terputus lebih dari 5 menit. Tekan Mulai siaran untuk bicara lagi.'],
  pindah: ['Pindah', 'Siaran dilanjutkan dari HP lain', 'Mikrofon HP ini sudah mati.'],
  'belum-dikabari': ['Berhenti', 'Mikrofon sudah mati', 'Server belum bisa dikabari. Pendengar melihat siaran selesai dalam sekitar 10 menit.'],
};
const GAGAL_MIK = {
  'izin-ditolak': ['Mikrofon belum diizinkan', 'Ketuk ikon di sebelah alamat situs, buka Izin, izinkan Mikrofon, lalu coba lagi.'],
  'tanpa-mik': ['Mikrofon tidak ditemukan', 'Pasang mikrofon atau pakai HP lain, lalu coba lagi.'],
  'mik-dipakai': ['Mikrofon sedang dipakai aplikasi lain', 'Tutup panggilan atau perekam suara, lalu coba lagi.'],
  'tanpa-rtc': ['Browser ini tidak bisa siaran', 'Buka halaman ini di Chrome atau Safari versi terbaru.'],
};

// Yang dilihat pemandu.
export function layarPandu({ ruang, tahap, putus, alasan, bisu, mik, gagal }) {
  if (tahap === 'izin') return layar('Izin', 'Izinkan mikrofon', 'Pilih Izinkan pada pertanyaan dari browser.', 'batal');
  if (tahap === 'sambung') {
    if (!gagal) return layar('Sambung', 'Menyambungkan', 'Biasanya beberapa detik.', 'batal');
    return layar('Gagal', 'Belum tersambung', gagal === 'tidak-tersambung' ? UDP_DITAHAN : 'Server belum bisa dihubungi. Halaman ini mencoba lagi sendiri.', 'batal', true);
  }
  if (tahap === 'tutup') return layar('Tunggu', 'Mengakhiri siaran', 'Mikrofon sudah mati.', '');
  if (tahap === 'ulang' || (tahap === 'siar' && putus)) return layar('Putus', 'Sambungan terputus', 'Menyambung lagi sendiri. Rombongan belum mendengar suaramu.', 'siar', true);
  if (tahap === 'siar') {
    if (mik === 'dipakai') return layar('Tertahan', 'Mikrofon dipakai aplikasi lain', 'Biasanya karena telepon masuk. Siaran lanjut sendiri setelah itu selesai.', 'siar', true);
    if (bisu) return layar('Bisu', 'Mikrofon bisu', 'Rombongan tidak mendengar apa pun sampai kamu buka lagi.', 'siar');
    if (mik === 'senyap') return layar('Senyap', 'Mikrofon tidak menangkap suara', 'Cek apakah lubang mikrofon tertutup atau earphone bermasalah.', 'siar', true);
    return layar('Siaran', 'Sedang siaran', 'Biarkan layar HP ini menyala. Kalau terkunci, suaramu bisa berhenti.', 'siar');
  }
  if (alasan === 'tidak-ada') return layar('Tidak ada', 'Ruang ini tidak ada', 'Sudah lewat masa simpannya, atau kodenya salah. Buat ruang baru di halaman depan.', '', true);
  if (alasan === 'kunci') return layar('Kunci', 'HP ini bukan pemegang ruang ini', 'Untuk bicara, minta link pemandu dari HP yang membuat ruang. Untuk mendengar, buka halaman pendengar.', '', true);
  if (!ruang) {
    return alasan === 'jaringan'
      ? layar('Putus', 'Tidak tersambung ke server', 'Nyalakan data seluler atau Wi-Fi. Halaman ini mencoba lagi sendiri.', '', true)
      : layar('Tunggu', 'Membuka ruang', 'Sebentar.', '');
  }
  if (alasan === 'waktu') return layar('Berhenti', 'Siaran berhenti sendiri', `Batasnya ${lama(ruang.batas.menit * 60)} sekali siaran. Kamu bisa langsung mulai lagi.`, 'mulai');
  if (BERHENTI[alasan]) return layar(...BERHENTI[alasan], 'mulai');
  if (GAGAL_MIK[alasan]) return layar('Gagal', ...GAGAL_MIK[alasan], alasan === 'tanpa-rtc' ? '' : 'mulai', true);
  if (alasan) return layar('Gagal', 'Siaran tidak bisa dimulai', kalimatGalat(alasan), 'mulai', true);
  if (ruang.siaran) return layar('Jalan', 'Siaran masih berjalan', 'Tekan Lanjutkan siaran untuk bicara dari HP ini.', 'lanjut');
  return layar('Siap', 'Siap siaran', 'Browser akan meminta izin mikrofon. Biarkan layar HP ini menyala selama siaran.', 'mulai');
}

// Memutar suara pemandu, dengan dua cara, karena HP berbeda-beda saat layarnya terkunci:
//
// "alat"    iPhone dan iPad mulai iOS 17.6. Suara lewat Web Audio, elemen <audio> tetap dipasangi suara yang sama
//           tetapi bisu. Versi sebelumnya menghentikan Web Audio begitu layar terkunci (bug WebKit 261554).
// "elemen"  Selain itu. Elemen <audio> berbunyi langsung, ditemani nada yang tidak terdengar supaya Chrome
//           menganggap halaman ini pemutar musik. Nada kedua lewat Web Audio menjaga halaman tidak dibekukan saat
//           nada pertama dijeda telepon, aplikasi lain, atau tombol jeda.
//
// Pembagian caranya dipelajari dari silent-disco oleh rundmt (MIT), github.com/rundmt/silent-disco.
// Panjang nadanya beda: Chrome hanya memberi sesi media penuh untuk bunyi minimal 5 detik.

const apel = (ua, sentuh) => /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && sentuh > 1);

export function caraBawaan(ua = navigator.userAgent, sentuh = navigator.maxTouchPoints) {
  const [, besar, kecil] = /(?:OS |Version\/)(\d+)[._](\d+)/.exec(ua) || [];
  return apel(ua, sentuh) && besar * 100 + Number(kecil) >= 1706 ? 'alat' : 'elemen';
}

// Nada 20 Hz sekeras -60 dB. Telinga tidak mendengarnya, Chrome menghitungnya sebagai bunyi.
function nadaSunyi(detik = 10) {
  const laju = 8_000;
  const n = laju * detik;
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const teks = (di, isi) => { for (let i = 0; i < isi.length; i += 1) v.setUint8(di + i, isi.charCodeAt(i)); };
  teks(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  teks(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, laju, true);
  v.setUint32(28, laju * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  teks(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i += 1) v.setInt16(44 + i * 2, Math.round(33 * Math.sin((2 * Math.PI * 20 * i) / laju)), true);
  return URL.createObjectURL(new Blob([v.buffer], { type: 'audio/wav' }));
}

// Nada yang sama lewat Web Audio, berbunyi terus sampai alatnya ditutup.
function alatSunyi(pilihan) {
  const alat = new (window.AudioContext || window.webkitAudioContext)(pilihan);
  const senyap = alat.createGain();
  senyap.gain.value = 0.001;
  const osilator = alat.createOscillator();
  osilator.frequency.value = 20;
  osilator.connect(senyap);
  senyap.connect(alat.destination);
  osilator.start();
  return alat;
}

const putar = (el) => { el.play().catch(() => {}); };

// Harus dibuat di dalam ketukan, karena browser HP hanya mengizinkan suara setelah layar disentuh.
export function buatPemutar(cara, judul) {
  const audio = new Audio();
  audio.autoplay = true;
  audio.setAttribute('playsinline', '');
  let sumber = null;
  let alat = null;
  let nada = null;
  let ditahan = 0; // lama <audio> dijeda, dalam milidetik
  let sejak = 0;
  audio.addEventListener('pause', () => { sejak = performance.now(); });
  audio.addEventListener('play', () => { if (sejak) ditahan += performance.now() - sejak; sejak = 0; });

  if (cara === 'alat') {
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    alat = alatSunyi(); // nadanya menjaga halaman tetap hidup selama menunggu pemandu
    audio.muted = true;
  } else {
    nada = new Audio(nadaSunyi());
    nada.loop = true;
    // Kalau nada <audio> sedang dijeda dan pemandu membisukan mikrofon, halaman diam total. Chrome Android membekukannya
    // semenit kemudian, lalu suaranya tidak kembali. Nada lewat Web Audio tidak ikut dijeda.
    if (!apel(navigator.userAgent, navigator.maxTouchPoints)) alat = alatSunyi({ latencyHint: 'playback' });
  }

  const bangunkan = () => {
    if (alat && alat.state !== 'running') alat.resume().catch(() => {});
    if (nada && nada.paused) putar(nada);
    if (audio.paused || !audio.srcObject) putar(audio);
  };

  if ('mediaSession' in navigator && typeof MediaMetadata === 'function') {
    navigator.mediaSession.metadata = new MediaMetadata({ title: judul, artist: 'Suara Pemandu', artwork: [{ src: '/ikon/ikon-512.png', sizes: '512x512', type: 'image/png' }] });
    navigator.mediaSession.setActionHandler('play', bangunkan);
    // Jeda bawaan Chrome hanya sampai ke nada, jadi tombolnya ditangani sendiri. Telepon dan aplikasi lain juga menjeda
    // nada, tetapi suaranya dibiarkan jalan: sesudah video di aplikasi lain, Chrome tidak memutar nada itu lagi.
    navigator.mediaSession.setActionHandler('pause', nada && (() => { audio.pause(); nada.pause(); }));
  }
  bangunkan();

  return {
    bangunkan,
    pasang(aliran) {
      audio.srcObject = aliran;
      if (!nada) {
        if (sumber) sumber.disconnect();
        sumber = alat.createMediaStreamSource(aliran);
        sumber.connect(alat.destination);
      }
      bangunkan();
    },
    lepas() {
      if (sumber) sumber.disconnect();
      sumber = null;
      audio.srcObject = null;
    },
    // Detik selama tidak dijeda. Browser tetap menghitung suara yang datang walau pemutarnya dijeda, dan currentTime aliran
    // langsung di Chrome lama mengikuti jam pemandu, jadi waktunya diukur sendiri.
    detik: () => (nada ? ((sejak || performance.now()) - ditahan) / 1_000 : alat.currentTime),
    // Benar kalau HP menahan bunyi, misalnya karena telepon masuk atau tombol jeda di layar kunci.
    tertahan: () => (nada ? nada.paused || (!!audio.srcObject && audio.paused) : alat.state !== 'running'),
    tutup() {
      this.lepas();
      audio.pause();
      if (alat) alat.close().catch(() => {});
      if (nada) {
        nada.pause();
        URL.revokeObjectURL(nada.src);
        nada.removeAttribute('src');
        nada.load();
      }
      if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
    },
  };
}

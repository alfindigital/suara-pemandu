// Halaman pemandu.
import { $, api, catatRuang, ruangKu, tampil, tidur, tulis } from './umum.js';
import { HILANG, SENYAP, bacaPandu, bidang, hitungan, jamDinding, jeda, laporanLayar, layarPandu, linkDengar, linkPindah, pencatat, tulisKode } from './hitung.js';
import { sambungKabar } from './kabel.js';
import { jalurQr } from './qr.js';
import { bisaRtc, galat, terbitkan, tungguPulih, ukur } from './rtc.js';

const MIK_LAMA_HILANG = 20_000; // Cloudflare melepas suara yang 30 detik tanpa paket, jadi disiarkan ulang sebelum itu
const TANPA_BUNYI = 20_000;
const COBA_MULAI = 5; // siaran pertama yang gagal sebanyak ini berhenti mencoba, mikrofonnya dilepas

const alamat = bacaPandu(location.hash);
const kode = alamat?.kode || '';
const tercatat = ruangKu().find((r) => r.kode === kode);
const kunci = alamat?.kunci || tercatat?.kunci || '';

const s = {
  ruang: null,
  tahap: 'diam', // diam, izin, sambung, siar, ulang, tutup
  alasan: kunci ? '' : 'kunci',
  bisu: false,
  mik: 'ok', // ok, dipakai (aplikasi lain), senyap
  putus: false, // sedang siaran, tetapi sambungan suaranya hilang
  gagal: '', // alasan upaya terakhir tidak tersambung
  yakin: false, // sedang ditanya sebelum mengakhiri
  kabarPutus: false,
};
const nomorKu = new Set(); // semua siaran yang dibuat halaman ini
const rekaman = pencatat();
let kabel = null;
let mik = null;
let pc = null;
let putaran = 0; // naik setiap kali upaya lama dibatalkan
let bedaJam = 0;
let layarNyala = null;
let mati = null; // { sejak, rekaman } selama layar terkunci
let lalu = {};
let bisuDikirim = { nilai: false, saat: 0 };

function gambar() {
  const l = layarPandu(s);
  const siar = l.tombol === 'siar';
  const bisaAkhiri = siar || l.tombol === 'lanjut';
  const h = s.ruang?.siaran;
  const fokus = document.activeElement;
  tulis($('nama'), s.ruang?.nama || tercatat?.nama || 'Ruang rombongan');
  tulis($('kata'), l.kata);
  tulis($('judul'), l.judul);
  tulis($('rinci'), l.rinci);
  $('status').classList.toggle('masalah', l.masalah);
  tampil($('payung'), siar || s.tahap === 'sambung' || s.tahap === 'tutup');
  tampil($('siar'), siar);
  tampil($('kabarPutus'), siar && s.tahap === 'siar' && s.kabarPutus);
  tampil($('mulai'), l.tombol === 'mulai' || l.tombol === 'lanjut');
  tulis($('mulai'), l.tombol === 'lanjut' ? 'Lanjutkan siaran' : l.masalah ? 'Coba lagi' : 'Mulai siaran');
  tampil($('bisu'), siar && !s.yakin);
  tulis($('bisu'), s.bisu ? 'Buka mikrofon' : 'Bisukan mikrofon');
  tampil($('akhiri'), bisaAkhiri && !s.yakin);
  tampil($('yakin'), bisaAkhiri && s.yakin);
  tampil($('batal'), l.tombol === 'batal');
  tampil($('baru'), s.alasan === 'tidak-ada');
  tampil($('keDengar'), s.alasan === 'kunci');
  tampil($('samping'), !!s.ruang && s.alasan !== 'tidak-ada' && s.alasan !== 'kunci');
  if (s.tahap !== 'siar') $('ukur').dataset.bidang = 0;
  if (siar && h) {
    const kini = Date.now() + bedaJam;
    const sisa = (h.habis - kini) / 60_000;
    tulis($('detik'), hitungan((kini - h.mulai) / 1000));
    tulis($('jumlah'), String(s.ruang.pendengar));
    tulis($('batas'), `mendengar, paling banyak ${s.ruang.batas.pendengar}`);
    tulis($('sampai'), sisa < 5 ? `Siaran berhenti sendiri ${Math.max(1, Math.ceil(sisa))} menit lagi.` : `Berhenti sendiri pukul ${jamDinding(h.habis - bedaJam)}.`);
    $('sampai').classList.toggle('segera', sisa < 5);
  } else tulis($('detik'), '');
  // Tombol yang baru ditekan hilang dari layar. Fokus dipindah ke judul supaya pemakai pembaca layar tidak tersesat.
  if (fokus && fokus !== document.body && !fokus.getClientRects().length) $('judul').focus({ preventScroll: true });
}

function lapor(teks) {
  tulis($('laporan'), teks);
  tampil($('laporan'), !!teks);
}

const ALASAN_MIK = { NotAllowedError: 'izin-ditolak', SecurityError: 'izin-ditolak', NotFoundError: 'tanpa-mik', OverconstrainedError: 'tanpa-mik' };
async function ambilMik() {
  if (!bisaRtc() || !navigator.mediaDevices?.getUserMedia) throw galat('tanpa-rtc');
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    throw galat(ALASAN_MIK[e.name] || 'mik-dipakai');
  }
}
const matikan = (aliran) => { if (aliran) aliran.getTracks().forEach((t) => t.stop()); };
const trekKu = () => mik.getAudioTracks()[0];
function pasangMik(aliran) {
  matikan(mik);
  mik = aliran;
  trekKu().enabled = !s.bisu;
}

// Layar yang mati menghentikan mikrofon di banyak HP. Kalau browser menolak, kalimat di layar sudah mengingatkan.
// Safari hanya mengizinkannya dalam 5 detik setelah ketukan, jadi diminta di setiap ketukan selama belum dipegang.
async function jagaLayar() {
  if (!navigator.wakeLock || document.hidden || s.tahap === 'diam' || layarNyala?.released === false) return;
  const baru = await navigator.wakeLock.request('screen').catch(() => null);
  if (!baru) return;
  lepasLayar(); // dua permintaan bisa dijawab berurutan, dan hanya satu yang dipegang
  layarNyala = baru;
  if (s.tahap === 'diam') lepasLayar(); // siarannya berakhir selama menunggu
}

function lepasLayar() {
  if (layarNyala) layarNyala.release().catch(() => {});
  layarNyala = null;
}

function lepas() {
  if (pc) pc.close();
  pc = null;
  rekaman.baru();
}

function berhenti(alasan) {
  putaran += 1;
  lepas();
  matikan(mik);
  mik = null;
  lepasLayar();
  mati = null;
  Object.assign(s, { tahap: 'diam', alasan, bisu: false, mik: 'ok', putus: false, gagal: '', yakin: false });
  gambar();
}

function lanjut() {
  lalu.saat = Date.now();
  lalu.sambung = lalu.saat;
  Object.assign(s, { tahap: 'siar', putus: false, gagal: '' });
}

async function adaPaket(sambungan) {
  for (let i = 0; i < 50; i += 1) {
    if ((await ukur(sambungan)).paket > 0) return;
    await tidur(100);
  }
  throw galat('tanpa-suara');
}

// Satu upaya siaran. Mengembalikan '' kalau suara sampai di Cloudflare, atau alasan gagalnya.
async function siarkan(batal) {
  let baru = null;
  try {
    baru = await terbitkan(trekKu(), async (sdp) => {
      const d = await api(`/ruang/${kode}/siaran`, { sdp }, kunci);
      if (d.nomor) nomorKu.add(d.nomor);
      return d;
    });
    if (!batal()) await adaPaket(baru.pc);
    if (batal()) throw galat('batal');
    const d = await api(`/ruang/${kode}/siap`, { nomor: baru.nomor, bisu: s.bisu }, kunci);
    if (batal()) {
      // Batalkan ditekan tepat saat server mengiyakan. Siaran yang terlanjur tercatat diakhiri.
      // Kalau berhentinya karena alasan lain, misalnya pindah HP, siaran yang jalan bukan milik HP ini.
      if (!d.galat && s.tahap === 'diam' && !s.alasan) api(`/ruang/${kode}/selesai`, {}, kunci);
      throw galat('batal');
    }
    if (d.galat) throw galat(d.galat);
    pc = baru.pc;
    lalu = { paket: 0, bunyi: Date.now(), energi: 0, durasi: 0 };
    lanjut();
    terima(d);
    return '';
  } catch (e) {
    if (baru) baru.pc.close();
    return e.galat || 'sfu';
  }
}

async function sambung(lanjutan) {
  putaran += 1;
  const giliran = putaran;
  const batal = () => giliran !== putaran;
  // Server ditanya dulu: jangan merebut siaran yang sudah dilanjutkan dari HP lain, atau yang sudah berakhir.
  const tanya = async () => {
    const d = await api(`/ruang/${kode}`);
    if (batal()) return false;
    s.gagal = d.galat || '';
    terima(d);
    return d.galat !== 'jaringan';
  };
  s.tahap = lanjutan ? 'ulang' : 'sambung';
  for (let ke = 1; !batal(); ke += 1) {
    gambar();
    if (lanjutan) {
      const hasil = await tungguPulih(pc, { paket: lalu.paket, tanya, batal });
      if (batal()) return;
      if (hasil === 'hidup') {
        lanjut();
        gambar();
        return;
      }
    }
    lepas();
    if (trekKu().readyState === 'live' && !trekKu().muted) {
      const hasil = await siarkan(batal);
      if (batal()) return;
      if (!hasil) {
        // Di layar sempit, ajakan dilipat supaya tombol siaran tidak terdorong. Di layar lebar tempatnya ada.
        if (!lanjutan && !matchMedia('(min-width: 860px)').matches) $('undangan').open = false;
        gambar();
        return;
      }
      if (['tidak-ada', 'kunci', 'belum-dipasang'].includes(hasil) || (!lanjutan && ke >= COBA_MULAI)) {
        berhenti(hasil);
        return;
      }
      s.gagal = hasil;
      gambar();
    } else await gantiMik();
    await tidur(jeda(ke));
  }
}

async function mulai() {
  if (s.tahap !== 'diam') return;
  putaran += 1;
  const giliran = putaran;
  lapor('');
  Object.assign(s, { tahap: 'izin', alasan: '' });
  gambar();
  try {
    const aliran = await ambilMik();
    if (giliran !== putaran) {
      matikan(aliran);
      return;
    }
    pasangMik(aliran);
  } catch (e) {
    if (giliran === putaran) berhenti(e.galat);
    return;
  }
  sambung(false);
}

async function akhiri() {
  putaran += 1;
  matikan(mik); // mikrofon mati saat ini juga
  Object.assign(s, { tahap: 'tutup', yakin: false });
  gambar();
  // Sambungannya ditutup sesudah server menjawab. Kalau HP memutus lebih dulu, Cloudflare baru menjawab 5 detik kemudian.
  let d;
  for (let ke = 1; ke <= 3; ke += 1) {
    d = await api(`/ruang/${kode}/selesai`, {}, kunci);
    if (!d.galat) break;
    await tidur(jeda(ke));
  }
  berhenti(d.galat ? 'belum-dikabari' : 'pemandu');
  if (!d.galat) terima(d);
}

function terima(d) {
  if (d.galat === 'tidak-ada' || d.galat === 'kunci') {
    berhenti(d.galat);
    return;
  }
  s.kabarPutus = !!d.galat;
  if (d.galat) {
    if (!s.ruang) s.alasan = 'jaringan';
    gambar();
    return;
  }
  if (s.ruang && s.ruang.jam > d.jam) return;
  if (!s.ruang && s.alasan === 'jaringan') s.alasan = '';
  if (d.habis !== s.ruang?.habis) catatRuang({ kode, kunci, nama: d.nama, habis: d.habis });
  // Jawaban HTTP biasa tidak memuat jumlah pendengar, jadi angka terakhir dipertahankan.
  s.ruang = { ...d, pendengar: d.pendengar ?? s.ruang?.pendengar ?? 0 };
  bedaJam = d.jam - Date.now();
  const h = d.siaran;
  if (s.tahap === 'siar' || s.tahap === 'ulang') {
    if (!h) {
      berhenti(d.akhir?.sebab || 'putus');
      return;
    }
    if (!nomorKu.has(h.nomor)) {
      berhenti('pindah');
      return;
    }
  }
  gambar();
}

// Mikrofonnya sendiri dimatikan di HP ini saat tombol ditekan. Server hanya dikabari supaya layar rombongan benar.
// Server memutus sambungan yang mengirim terlalu rapat, jadi jaraknya dijaga dan sisanya disusulkan pantau().
function samakanBisu() {
  const h = s.ruang?.siaran;
  if (s.tahap !== 'siar' || !h || h.bisu === s.bisu) return;
  const jarak = bisuDikirim.nilai === s.bisu ? 5_000 : 1_000; // yang sama baru diulang kalau 5 detik tidak dijawab
  if (Date.now() - bisuDikirim.saat < jarak) return;
  if (kabel.kirim({ bisu: s.bisu })) bisuDikirim = { nilai: s.bisu, saat: Date.now() };
}

// Kabar dari server berarti internetnya sudah kembali, jadi tidak perlu menunggu giliran mencoba berikutnya.
function saatKabar(d) {
  terima(d);
  if (!d.galat && s.tahap === 'ulang' && s.gagal === 'jaringan') sambung(true);
}

// Mikrofon dicabut atau direbut aplikasi lain. Diambil lagi begitu bisa, tanpa mengulang siaran kalau hanya sebentar.
async function gantiMik() {
  const ini = putaran;
  const aliran = await ambilMik().catch(() => null);
  if (!aliran) return;
  if (ini !== putaran) {
    matikan(aliran);
    return;
  }
  pasangMik(aliran);
  if (pc) await pc.getSenders()[0].replaceTrack(trekKu()).catch(() => {});
}

async function periksaMik(energi, durasi, kini) {
  const trek = trekKu();
  const hilang = trek.readyState !== 'live' || trek.muted;
  if (s.bisu || energi > 0 || hilang) lalu.bunyi = kini;
  s.mik = hilang ? 'dipakai' : durasi > 0 && kini - lalu.bunyi > TANPA_BUNYI ? 'senyap' : 'ok';
  if (hilang) {
    lalu.hilang = lalu.hilang || kini;
    lalu.saat = kini;
    if (trek.readyState !== 'live' && kini - (lalu.ganti || 0) > 3_000) {
      lalu.ganti = kini;
      await gantiMik();
    }
  } else if (lalu.hilang) {
    const lamanya = kini - lalu.hilang;
    lalu.hilang = 0;
    if (lamanya > MIK_LAMA_HILANG) {
      lepas();
      sambung(true);
    }
  }
}

let sibuk = false;
async function pantau() {
  if (sibuk || (s.tahap !== 'siar' && s.tahap !== 'ulang')) return;
  sibuk = true;
  const kini = Date.now();
  if (kini - (lalu.tik || kini) > 4_000) Object.assign(lalu, { saat: kini, sambung: kini }); // HP baru bangun: beri waktu sebelum menilai putus
  lalu.tik = kini;
  const ini = pc;
  const u = ini && (await ukur(ini).catch(() => null));
  if (u && pc === ini && s.tahap === 'siar') {
    const [energi, durasi] = [u.energi - lalu.energi, u.durasi - lalu.durasi];
    // Browser tetap menghitung paket terkirim walau sambungannya hilang, jadi statusnya dinilai terpisah.
    const status = ini.connectionState;
    s.putus = status !== 'connected';
    if (!s.putus) lalu.sambung = kini;
    rekaman.catat(u.durasi);
    if (u.paket > lalu.paket) lalu.saat = kini;
    Object.assign(lalu, { paket: u.paket, energi: u.energi, durasi: u.durasi });
    $('ukur').dataset.bidang = s.bisu ? 0 : bidang(energi, durasi);
    await periksaMik(energi, durasi, kini);
    const tamat = status === 'failed' || status === 'closed';
    if (pc === ini && (tamat || kini - lalu.sambung > HILANG || kini - lalu.saat > SENYAP)) sambung(true);
  }
  samakanBisu();
  gambar();
  sibuk = false;
}

async function salin(teks, kabar, id) {
  const bisa = await navigator.clipboard?.writeText(teks).then(() => true, () => false);
  tulis($(id), bisa ? kabar : `Salin sendiri: ${teks}`);
}

function siapkanUndangan() {
  const link = linkDengar(location.origin, kode);
  tulis($('kode'), tulisKode(kode));
  $('kode').setAttribute('aria-label', `Kode ${[...kode].join(' ')}`);
  tulis($('situs'), location.host);
  $('keDengar').href = linkDengar('', kode);
  try {
    const { sisi, d } = jalurQr(link);
    $('qr').setAttribute('viewBox', `0 0 ${sisi} ${sisi}`);
    $('jalurQr').setAttribute('d', d);
  } catch {
    $('qr').remove(); // Alamat situs terlalu panjang. Link dan kodenya tetap bisa dipakai.
  }
  tampil($('bagikan'), !!navigator.share);
  $('bagikan').addEventListener('click', () => {
    navigator.share({ title: s.ruang.nama, text: `Dengarkan pemandu ${s.ruang.nama}. Kode: ${kode}`, url: link }).catch(() => {});
  });
  $('salin').addEventListener('click', () => salin(link, 'Link rombongan sudah disalin.', 'disalin'));
  $('salinPandu').addEventListener('click', () => salin(linkPindah(location.origin, kode, kunci), 'Link pemandu sudah disalin. Jangan kirim ke grup rombongan.', 'panduDisalin'));
}

$('mulai').addEventListener('click', mulai);
$('batal').addEventListener('click', () => berhenti(''));
$('bisu').addEventListener('click', () => {
  s.bisu = !s.bisu;
  if (mik) trekKu().enabled = !s.bisu;
  samakanBisu();
  gambar();
});
$('akhiri').addEventListener('click', () => { s.yakin = true; gambar(); $('tidak').focus(); });
$('tidak').addEventListener('click', () => { s.yakin = false; gambar(); $('akhiri').focus(); });
$('ya').addEventListener('click', akhiri);
document.addEventListener('click', jagaLayar);

document.addEventListener('visibilitychange', async () => {
  if (document.hidden) {
    if (s.tahap === 'siar') mati = { sejak: Date.now(), rekaman: rekaman.total() };
    return;
  }
  jagaLayar();
  if (!mati) return;
  const { sejak, rekaman: awal } = mati;
  mati = null;
  const kini = Date.now();
  if (pc) rekaman.catat((await ukur(pc).catch(() => ({ durasi: 0 }))).durasi);
  const l = laporanLayar((kini - sejak) / 1000, rekaman.total() - awal, 'Mikrofon');
  if (l) lapor(l.teks);
});
addEventListener('hashchange', () => location.reload());
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
addEventListener('beforeunload', (e) => {
  if (s.tahap === 'siar' || s.tahap === 'ulang') {
    e.preventDefault();
    e.returnValue = '';
  }
});

if (!kode) location.replace('/');
else {
  // Kunci dibuang dari alamat begitu tersimpan, supaya tidak ikut terkirim saat alamat halaman ini dibagikan.
  if (alamat.kunci && catatRuang({ kode, kunci, nama: tercatat?.nama || '', habis: Date.now() + 86_400_000 })) history.replaceState(null, '', `#${kode}`);
  siapkanUndangan();
  gambar();
  if (kunci) kabel = sambungKabar(kode, { kunci, saat: saatKabar });
  setInterval(pantau, 250);
}

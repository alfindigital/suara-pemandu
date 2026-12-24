// Halaman pendengar.
import { $, ambil, api, simpan, tampil, tidur, tulis } from './umum.js';
import { akhiriYangLewat, bidang, hitungan, jeda, kodeDari, laporanLayar, layarDengar, linkDengar, pencatat, penunggu } from './hitung.js';
import { sambungKabar } from './kabel.js';
import { bisaRtc, langgan, tungguPulih, ukur } from './rtc.js';
import { buatPemutar, caraBawaan } from './suara.js';

const kode = kodeDari(location.hash);
const CATATAN = `dengar-${kode}`;
const dulu = ambil('sessionStorage', CATATAN, {});

const s = {
  ruang: kode ? null : { galat: 'tanpa-kode' },
  ingin: false, // sudah menekan Dengarkan
  tahap: 'diam', // diam, tunggu (pemandu), sambung, dengar
  pernah: false, // suara pernah masuk sejak menekan Dengarkan
  galat: bisaRtc() ? '' : 'tanpa-rtc',
  tertahan: false, // HP menahan bunyi
  sepi: false, // tersambung, tetapi paket suara tidak datang
  bosan: false,
};
const suara = pencatat();
let cara = ambil('localStorage', 'cara', '') || caraBawaan();
let kabel = null;
let pemutar = null;
let aliran = null;
let pc = null;
let nomor = ''; // siaran yang tersambung di pc
let tujuan = ''; // siaran yang sedang dicoba
let slot = typeof dulu.slot === 'string' ? dulu.slot : '';
let putaran = 0; // naik setiap kali upaya lama dibatalkan
let bedaJam = 0;
let sudahBosan = penunggu();
let mati = null; // { sejak, suara, bunyi } selama layar terkunci
let lalu = {};

const catat = () => simpan('sessionStorage', CATATAN, s.ingin ? { slot, mati: mati ? mati.sejak : 0 } : null);

function gambar() {
  const l = layarDengar(s);
  const fokus = document.activeElement;
  const ada = !!s.ruang && !s.ruang.galat;
  tulis($('nama'), s.ruang?.nama || 'Ruang rombongan');
  tulis($('kata'), l.kata);
  tulis($('judul'), l.judul);
  tulis($('rinci'), l.rinci);
  tulis($('detik'), s.ingin && s.ruang?.siaran ? hitungan((Date.now() + bedaJam - s.ruang.siaran.mulai) / 1000) : '');
  tulis($('cara'), `Sekarang memakai cara ${cara === caraBawaan() ? 1 : 2}.`);
  $('status').classList.toggle('masalah', l.masalah);
  tampil($('dengar'), l.tombol === 'dengar');
  tampil($('bunyikan'), l.tombol === 'bunyikan');
  tampil($('berhenti'), l.tombol === 'berhenti' || l.tombol === 'bunyikan');
  tampil($('masuk'), !!s.ruang?.galat);
  tampil($('bantuan'), ada);
  tampil($('tahu'), ada);
  if (s.tahap !== 'dengar') $('ukur').dataset.bidang = 0;
  // Tombol yang baru ditekan hilang dari layar. Fokus dipindah ke judul supaya pemakai pembaca layar tidak tersesat.
  if (fokus && fokus !== document.body && !fokus.getClientRects().length) $('judul').focus({ preventScroll: true });
}

function lapor(teks) {
  tulis($('laporan'), teks);
  tampil($('laporan'), !!teks);
}

// Menutup sambungan suara. Pemutarnya tetap hidup supaya HP tidak perlu disentuh lagi.
function lepas() {
  if (pc) pc.close();
  pc = null;
  nomor = '';
  aliran = null;
  s.sepi = false;
  suara.baru();
  if (pemutar) pemutar.lepas();
}

async function hentikan() {
  const lama = pc;
  const tempat = slot;
  putaran += 1;
  pc = null;
  slot = '';
  lepas();
  if (pemutar) pemutar.tutup();
  pemutar = null;
  mati = null;
  Object.assign(s, { ingin: false, tahap: 'diam', pernah: false, galat: '', tertahan: false, bosan: false });
  catat();
  // Bunyinya sudah berhenti. Server dikabari sebelum sambungannya diputus, alasannya ada di masuk().
  if (tempat) await api(`/ruang/${kode}/pergi`, { slot: tempat });
  if (lama) lama.close();
}

// Satu upaya masuk. Mengembalikan '' kalau suara tersambung, atau alasan gagalnya.
async function masuk(batal) {
  const d = await api(`/ruang/${kode}/dengar`, slot ? { slot } : {});
  if (batal()) {
    // Upaya ini sudah diganti atau dihentikan. Tempat yang terlanjur diberikan dikembalikan.
    if (d.slot && d.slot !== slot) api(`/ruang/${kode}/pergi`, { slot: d.slot });
    return 'batal';
  }
  // Sambungan lama baru dilepas di sini. Cloudflare menutup sesi yang masih hidup dalam 0,3 detik, tetapi butuh
  // 5 detik kalau HP memutusnya lebih dulu. Selama tidak ada internet, sambungan itu masih bisa hidup lagi.
  if (d.galat !== 'jaringan') lepas();
  if (d.galat) return d.galat;
  slot = d.slot;
  tujuan = d.nomor;
  catat();
  try {
    const baru = await langgan(d.sdp, (sdp) => api(`/ruang/${kode}/jawab`, { slot: d.slot, sdp }), (a) => {
      if (batal()) return;
      aliran = a;
      pemutar.pasang(a);
    });
    if (batal()) {
      baru.close();
      return 'batal';
    }
    pc = baru;
    nomor = d.nomor;
    return '';
  } catch (e) {
    return e.galat || 'sfu';
  }
}

function tungguPemandu() {
  putaran += 1;
  lepas();
  Object.assign(s, { tahap: 'tunggu', galat: '' });
}

async function coba(tunda = 0) {
  putaran += 1;
  const giliran = putaran;
  const batal = () => giliran !== putaran;
  tujuan = s.ruang.siaran?.nomor || '';
  Object.assign(s, { tahap: 'sambung', galat: '' });
  gambar();
  if (tunda) await tidur(tunda);
  for (let ke = 1; !batal(); ke += 1) {
    const h = s.ruang.siaran;
    if (!h || h.putus) {
      tungguPemandu();
      gambar();
      return;
    }
    const hasil = await masuk(batal);
    if (batal()) return;
    s.galat = hasil;
    if (!hasil) {
      Object.assign(s, { tahap: 'dengar', pernah: true });
      lalu = { paket: 0, saat: Date.now(), energi: 0, durasi: 0 };
      gambar();
      return;
    }
    if (hasil === 'kuota') {
      hentikan();
      s.galat = 'kuota';
      gambar();
      return;
    }
    if (!pc) lepas();
    gambar();
    kabel.periksa();
    if (hasil === 'jaringan') {
      pulihkan(jeda(ke));
      return;
    }
    await tidur({ penuh: 20_000, laju: 30_000 }[hasil] || jeda(ke + (hasil === 'belum-suara' ? 1 : 0)));
  }
}

// Sambungan HP ini putus: ditunggu hidup lagi sendiri, atau masuk ulang begitu server terjangkau.
async function pulihkan(tunda = 0) {
  putaran += 1;
  const giliran = putaran;
  const batal = () => giliran !== putaran;
  tujuan = nomor;
  s.tahap = 'sambung';
  gambar();
  const tanya = async () => {
    const d = await api(`/ruang/${kode}`);
    if (batal()) return false;
    s.galat = '';
    terima(d);
    return d.galat !== 'jaringan';
  };
  const hasil = await tungguPulih(pc, { paket: lalu.paket, tanya, batal, tunda });
  if (batal()) return;
  if (hasil === 'baru') {
    coba();
    return;
  }
  Object.assign(s, { tahap: 'dengar', galat: '', sepi: false });
  lalu.saat = Date.now();
  gambar();
}

function terima(d) {
  if (d.galat) {
    if (d.galat === 'tidak-ada') {
      hentikan();
      s.ruang = d;
    } else if (s.tahap !== 'dengar' && s.galat !== 'tanpa-rtc') s.galat = d.galat;
    gambar();
    return;
  }
  if (s.ruang && s.ruang.jam > d.jam) return;
  s.ruang = d;
  bedaJam = d.jam - Date.now();
  if (s.tahap === 'diam' || s.tahap === 'tunggu') s.galat = s.galat === 'tanpa-rtc' || s.galat === 'kuota' ? s.galat : '';
  const h = d.siaran;
  if (s.ingin && !h && s.tahap !== 'tunggu') {
    tungguPemandu();
    slot = '';
    catat();
  }
  // Seluruh rombongan mendapat kabar pada detik yang sama, jadi masuknya disebar sampai 1,5 detik.
  const lain = s.tahap === 'tunggu' || h?.nomor !== (s.tahap === 'dengar' ? nomor : tujuan);
  if (s.ingin && h && !h.putus && lain) coba(Math.random() * 1_500);
  gambar();
}

// Kabar dari server berarti internetnya sudah kembali, jadi tidak perlu menunggu giliran mencoba berikutnya.
function saatKabar(d) {
  terima(d);
  if (!d.galat && s.tahap === 'sambung' && s.galat === 'jaringan') pulihkan();
}

function periksaSuara(u, kini) {
  if (u.paket > lalu.paket) Object.assign(lalu, { paket: u.paket, saat: kini });
  const diam = kini - lalu.saat;
  s.sepi = diam > 3_000;
  if (s.sepi) kabel.periksa();
  // Tersambung tetapi sepi berarti gangguannya di pihak pemandu, jadi cukup menunggu.
  // Dipulihkan hanya kalau sambungan HP ini yang rusak, atau sepi terlalu lama.
  const rusak = pc.connectionState === 'failed' || pc.connectionState === 'closed' || (pc.connectionState !== 'connected' && s.sepi);
  if (rusak || diam > 30_000) pulihkan();
}

let sibuk = false;
async function pantau() {
  if (sibuk || !s.ingin) return;
  sibuk = true;
  const kini = Date.now();
  const bangun = kini - (lalu.tik || kini) > 4_000; // HP baru bangun: beri waktu sebelum menilai putus
  lalu.tik = kini;
  if (bangun) lalu.saat = kini;
  lalu.tahan = pemutar.tertahan() ? lalu.tahan || kini : 0;
  s.tertahan = !!lalu.tahan && kini - lalu.tahan > 1_500;
  if (s.tahap !== 'dengar') s.ruang = akhiriYangLewat(s.ruang, kini + bedaJam);
  if (sudahBosan(s.tahap === 'dengar' || !!s.ruang.siaran, kini)) {
    hentikan();
    s.bosan = true;
  } else if (s.tahap === 'dengar') {
    const ini = pc;
    const u = await ukur(ini).catch(() => null);
    if (u && pc === ini && s.tahap === 'dengar') {
      suara.catat(u.nyata);
      if (!document.hidden) $('ukur').dataset.bidang = s.tertahan ? 0 : bidang(u.energi - lalu.energi, u.durasi - lalu.durasi);
      Object.assign(lalu, { energi: u.energi, durasi: u.durasi });
      periksaSuara(u, kini);
    }
  }
  gambar();
  sibuk = false;
}

// Saat layar menyala lagi: bandingkan lama layar mati dengan detik suara yang masuk dan yang dibunyikan.
async function laporkanLayar() {
  const { sejak, suara: awal, bunyi } = mati;
  const dibunyikan = pemutar.detik() - bunyi;
  const kini = Date.now();
  mati = null;
  catat();
  if (pc) suara.catat((await ukur(pc).catch(() => ({ nyata: 0 }))).nyata);
  const masukSelama = Math.min(suara.total() - awal, dibunyikan);
  await kabel.tanya();
  const habis = !s.ruang?.siaran && s.ruang?.akhir ? s.ruang.akhir.jam - bedaJam : kini;
  const l = laporanLayar((Math.min(kini, habis) - sejak) / 1000, masukSelama);
  if (l) lapor(l.baik ? l.teks : `${l.teks} Kalau siaran tadi tidak terputus, lihat caranya di bawah.`);
}

$('dengar').addEventListener('click', () => {
  lapor('');
  if (pemutar) pemutar.tutup();
  pemutar = buatPemutar(cara, s.ruang.nama);
  Object.assign(s, { ingin: true, galat: '', bosan: false });
  sudahBosan = penunggu();
  lalu = {};
  catat();
  coba();
});
$('bunyikan').addEventListener('click', () => { pemutar.bangunkan(); lalu.tahan = 0; s.tertahan = false; gambar(); });
$('berhenti').addEventListener('click', () => { hentikan(); gambar(); });
$('gantiCara').addEventListener('click', () => {
  cara = cara === 'alat' ? 'elemen' : 'alat';
  simpan('localStorage', 'cara', cara);
  if (pemutar) {
    pemutar.tutup();
    pemutar = buatPemutar(cara, s.ruang.nama);
    if (aliran) pemutar.pasang(aliran);
  }
  gambar();
});
$('masuk').addEventListener('submit', (e) => {
  e.preventDefault();
  const isi = kodeDari($('isiKode').value);
  tulis($('galatKode'), isi ? '' : 'Kodenya 8 angka, misalnya 4829 1307.');
  tampil($('galatKode'), !isi);
  if (isi === kode && isi) location.reload();
  else if (isi) location.assign(linkDengar('', isi));
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (s.tahap === 'dengar') mati = { sejak: Date.now(), suara: suara.total(), bunyi: pemutar.detik() };
    catat();
    return;
  }
  if (pemutar) pemutar.bangunkan();
  if (mati) laporkanLayar();
});
addEventListener('hashchange', () => location.reload());
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
addEventListener('pagehide', () => {
  if (slot) navigator.sendBeacon(`/api/ruang/${kode}/pergi`, new Blob([JSON.stringify({ slot })], { type: 'application/json' }));
  simpan('sessionStorage', CATATAN, null);
});

if (dulu.mati) lapor('Tadi HP ini menutup halaman saat layar mati, jadi suaranya berhenti. Tekan Dengarkan lagi, lalu lihat caranya di bawah.');
gambar();
if (kode) kabel = sambungKabar(kode, { saat: saatKabar });
setInterval(pantau, 250);

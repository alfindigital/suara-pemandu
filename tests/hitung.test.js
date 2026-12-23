import test from 'node:test';
import assert from 'node:assert/strict';
import { BATAS_TUNGGU, akhiriYangLewat, bacaPandu, bidang, hitungan, jamDinding, jeda, jedaKabar, kalimatGalat, kodeDari, lama, laporanLayar, layarDengar, layarPandu, linkDengar, linkPindah, pencatat, penunggu, tulisKode } from '../publik/js/hitung.js';

const KUNCI = 'abcdefghijklmnopqrstuvwxyz_-0123';

test('kode dibaca dari angka, angka berspasi, dan link utuh', () => {
  for (const teks of ['48291307', '4829 1307', ' 4829-1307 ', '4829.1307', 'https://contoh.id/d/#48291307', '#48291307', '482 913 07', '4829\u00a01307']) assert.equal(kodeDari(teks), '48291307', teks);
  for (const teks of ['', null, undefined, '4829130', '482913071', '08291307', 'abcdefgh', 'https://contoh.id/48291307', '48291307x', '#']) assert.equal(kodeDari(teks), '', String(teks));
});

test('alamat pemandu: kunci dipisah dari kode, bentuk lain ditolak', () => {
  assert.deepEqual(bacaPandu('#48291307'), { kode: '48291307', kunci: '' });
  assert.deepEqual(bacaPandu(`#48291307.${KUNCI}`), { kode: '48291307', kunci: KUNCI });
  for (const x of ['', '#', '#4829130', '#48291307.', '#48291307.pendek', `#48291307.${KUNCI}x`, `#48291307.${KUNCI} `]) assert.equal(bacaPandu(x), null, x);
});

test('link rombongan tidak pernah memuat kunci pemandu', () => {
  assert.equal(linkDengar('https://contoh.id', '48291307'), 'https://contoh.id/d/#48291307');
  assert.equal(linkDengar.length, 2, 'linkDengar tidak menerima kunci');
  assert.ok(linkPindah('https://contoh.id', '48291307', KUNCI).endsWith(`/pandu/#48291307.${KUNCI}`));
  assert.deepEqual(bacaPandu(new URL(linkPindah('https://contoh.id', '48291307', KUNCI)).hash), { kode: '48291307', kunci: KUNCI });
});

test('penulisan kode, waktu, dan lama', () => {
  assert.equal(tulisKode('48291307'), '4829 1307');
  assert.deepEqual([0, 9.9, 65, 3599, 3600, 3725, -5].map(hitungan), ['0:00', '0:09', '1:05', '59:59', '1:00:00', '1:02:05', '0:00']);
  assert.deepEqual([0, 40, 60, 750, 3600, 5400, 3665, 86_400, -3].map(lama), ['0 detik', '40 detik', '1 menit', '12 menit 30 detik', '1 jam', '1 jam 30 menit', '1 jam 1 menit', '24 jam', '0 detik']);
  assert.equal(jamDinding(new Date(2027, 1, 8, 9, 5).getTime()), '09.05');
});

test('jeda mencoba lagi naik sampai 15 detik dan selalu diacak', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 9].map((n) => jeda(n, () => 0.5)), [1000, 2000, 4000, 8000, 15_000, 15_000]);
  assert.deepEqual([0, 1].map((x) => Math.round(jeda(5, () => x))), [12_000, 18_000]);
});

test('kabar ruang yang gagal terus dijarangkan sampai 5 menit sekali', () => {
  assert.deepEqual([1, 40, 41, 5_000].map((n) => jedaKabar(n, () => 0.5)), [1000, 15_000, 300_000, 300_000]);
});

const MENIT = 60_000;
// Menjalankan hitungan seperti halaman: dipanggil tiap `tiap` milidetik selama `menit`.
function tungguSelama(bosan, dari, menit, { ada = false, tiap = 250 } = {}) {
  let kini = dari;
  for (; kini < dari + menit * MENIT; kini += tiap) if (bosan(ada, kini)) return { bosan: true, kini };
  return { bosan: false, kini };
}

test('pendengar berhenti menunggu setelah 60 menit tanpa siaran, bukan 60 menit sejak menekan Dengarkan', () => {
  const awal = Date.UTC(2027, 1, 8);
  assert.equal(BATAS_TUNGGU, 60 * MENIT);
  const b = penunggu();
  // Siaran 80 menit, lalu pemandunya terputus dan siarannya berakhir.
  const siar = tungguSelama(b, awal, 80, { ada: true });
  assert.equal(siar.bosan, false);
  const sepi = tungguSelama(b, siar.kini, 58);
  assert.equal(sepi.bosan, false);
  assert.equal(tungguSelama(b, sepi.kini, 3).bosan, true);
});

test('hitungan menunggu tetap benar di tab yang dijarangkan, dan HP yang tertidur tidak dihitung', () => {
  const awal = Date.UTC(2027, 1, 8);
  const jarang = tungguSelama(penunggu(), awal, 70, { tiap: MENIT });
  assert.ok(jarang.bosan && jarang.kini - awal <= 61 * MENIT, 'browser hanya membangunkan halaman semenit sekali');
  const b = penunggu();
  tungguSelama(b, awal, 5);
  assert.equal(b(false, awal + 200 * MENIT), false, 'HP bangun setelah tertidur lama');
  assert.equal(tungguSelama(b, awal + 200 * MENIT + 250, 60).bosan, true);
});

test('internet hilang saat siaran: halaman berhenti menunggu satu jam setelah batas waktu siaran itu', () => {
  const awal = Date.UTC(2027, 1, 8);
  let ruang = { nama: 'Bus 2', jam: awal, siaran: { nomor: 'a', habis: awal + 90 * MENIT }, akhir: null, batas: { pendengar: 10 } };
  const b = penunggu();
  let kini = awal;
  for (; kini < awal + 600 * MENIT; kini += 250) {
    ruang = akhiriYangLewat(ruang, kini);
    assert.equal(!!ruang.siaran, kini < awal + 90 * MENIT);
    if (b(!!ruang.siaran, kini)) break;
  }
  assert.equal(Math.round((kini - awal) / MENIT), 150);
  assert.deepEqual(ruang.akhir, { sebab: 'waktu', jam: awal + 90 * MENIT });
  assert.equal(ruang.jam, awal, 'kabar server berikutnya tetap diterima');
  assert.equal(layarDengar({ ruang, ingin: false, bosan: true }).judul, 'Berhenti menunggu');
  assert.equal(akhiriYangLewat(ruang, kini), ruang);
});

test('bidang payung naik mengikuti keras suara dan tidak pernah lewat 8', () => {
  const dariDb = (db) => bidang(10 ** (db / 10), 1);
  assert.deepEqual([-80, -54, -49, -34, -24, -14, 0].map(dariDb), [0, 0, 1, 4, 6, 8, 8]);
  for (const x of [[0, 1], [1, 0], [-1, 1], [NaN, 1], [undefined, undefined]]) assert.equal(bidang(...x), 0);
});

test('detik suara dijumlah melewati sambungan ulang', () => {
  const p = pencatat();
  p.catat(10);
  p.catat(12);
  p.baru();
  p.catat(3);
  p.catat(2);
  assert.equal(p.total(), 15);
  p.baru();
  p.baru();
  assert.equal(p.total(), 15);
});

test('laporan layar terkunci jujur ke dua arah', () => {
  assert.equal(laporanLayar(29, 0), null);
  assert.deepEqual(laporanLayar(3600, 3590), { baik: true, teks: 'Tadi layar mati 1 jam. Suara tetap masuk selama itu.' });
  assert.deepEqual(laporanLayar(3600, 50), { baik: false, teks: 'Tadi layar mati 1 jam, tetapi suara hanya masuk 50 detik.' });
  assert.equal(laporanLayar(100, 94).baik, false);
  assert.equal(laporanLayar(100, 500).baik, true);
  assert.match(laporanLayar(120, 3, 'Mikrofon').teks, /tetapi mikrofon hanya merekam 3 detik/);
});

const BATAS = { pendengar: 10, menit: 90 };
const siaran = (ubah = {}) => ({ nomor: 'n', bisu: false, putus: false, mulai: 0, habis: 1, ...ubah });
const ruang = (ubah = {}) => ({ nama: 'Bus 2', jam: 0, siaran: null, akhir: null, batas: BATAS, ...ubah });

test('setiap keadaan pendengar punya kata, judul, penjelasan, dan tombol yang benar', () => {
  const kasus = [
    [{ ruang: { galat: 'tanpa-kode' } }, 'Masuk ke ruang', ''],
    [{ galat: 'tanpa-rtc', ruang: ruang() }, 'Browser ini tidak bisa memutar siaran', ''],
    [{ ruang: null }, 'Membuka ruang', ''],
    [{ ruang: null, galat: 'jaringan' }, 'Tidak ada internet', ''],
    [{ ruang: { galat: 'tidak-ada' } }, 'Ruang ini tidak ada', ''],
    [{ ruang: ruang() }, 'Pemandu belum mulai', 'dengar'],
    [{ ruang: ruang({ siaran: siaran() }) }, 'Pemandu sedang siaran', 'dengar'],
    [{ ruang: ruang({ akhir: { jam: 0 } }) }, 'Siaran sudah selesai', 'dengar'],
    [{ ruang: ruang(), bosan: true }, 'Berhenti menunggu', 'dengar'],
    [{ ruang: ruang({ siaran: siaran() }), bosan: true }, 'Pemandu sedang siaran', 'dengar'],
    [{ ruang: ruang({ siaran: siaran() }), galat: 'kuota' }, 'Jatah mendengar situs ini habis', 'dengar'],
    [{ ingin: true, tahap: 'tunggu', ruang: ruang() }, 'Menunggu pemandu', 'berhenti'],
    [{ ingin: true, tahap: 'tunggu', ruang: ruang({ siaran: siaran({ putus: true }) }) }, 'Suara pemandu terputus', 'berhenti'],
    [{ ingin: true, tahap: 'tunggu', ruang: ruang({ akhir: { jam: 0 } }) }, 'Siaran selesai', 'berhenti'],
    [{ ingin: true, tahap: 'sambung', ruang: ruang({ siaran: siaran() }) }, 'Menyambungkan suara', 'berhenti'],
    [{ ingin: true, tahap: 'sambung', pernah: true, ruang: ruang({ siaran: siaran() }) }, 'Menyambung lagi', 'berhenti'],
    [{ ingin: true, tahap: 'sambung', galat: 'jaringan', ruang: ruang({ siaran: siaran() }) }, 'Tidak ada internet', 'berhenti'],
    [{ ingin: true, tahap: 'sambung', galat: 'penuh', ruang: ruang({ siaran: siaran() }) }, 'Ruang ini penuh', 'berhenti'],
    [{ ingin: true, tahap: 'sambung', galat: 'tidak-tersambung', ruang: ruang({ siaran: siaran() }) }, 'Belum tersambung', 'berhenti'],
    [{ ingin: true, tahap: 'sambung', galat: 'laju', ruang: ruang({ siaran: siaran() }) }, 'Terlalu banyak yang masuk bersamaan', 'berhenti'],
    [{ ingin: true, tahap: 'dengar', ruang: ruang({ siaran: siaran() }) }, 'Suara masuk', 'berhenti'],
    [{ ingin: true, tahap: 'dengar', ruang: ruang({ siaran: siaran({ bisu: true }) }) }, 'Pemandu mematikan mikrofon sebentar', 'berhenti'],
    [{ ingin: true, tahap: 'dengar', ruang: ruang({ siaran: siaran({ putus: true }) }) }, 'Suara pemandu terputus', 'berhenti'],
    [{ ingin: true, tahap: 'dengar', sepi: true, ruang: ruang({ siaran: siaran() }) }, 'Suara terputus', 'berhenti'],
    [{ ingin: true, tahap: 'dengar', sepi: true, ruang: ruang({ siaran: siaran({ putus: true }) }) }, 'Suara pemandu terputus', 'berhenti'],
    [{ ingin: true, tahap: 'dengar', tertahan: true, ruang: ruang({ siaran: siaran() }) }, 'Suara tertahan di HP ini', 'bunyikan'],
  ];
  for (const [s, judul, tombol] of kasus) {
    const l = layarDengar(s);
    assert.deepEqual([l.judul, l.tombol], [judul, tombol], JSON.stringify(s));
    assert.ok(l.kata && l.kata.length <= 9 && l.rinci, judul);
  }
});

test('setiap keadaan pemandu punya kata, judul, penjelasan, dan tombol yang benar', () => {
  const r = ruang();
  const kasus = [
    [{ ruang: null, tahap: 'diam' }, 'Membuka ruang', ''],
    [{ ruang: null, tahap: 'diam', alasan: 'jaringan' }, 'Tidak tersambung ke server', ''],
    [{ ruang: null, tahap: 'diam', alasan: 'kunci' }, 'HP ini bukan pemegang ruang ini', ''],
    [{ ruang: r, tahap: 'diam', alasan: 'tidak-ada' }, 'Ruang ini tidak ada', ''],
    [{ ruang: r, tahap: 'diam' }, 'Siap siaran', 'mulai'],
    [{ ruang: ruang({ siaran: siaran() }), tahap: 'diam' }, 'Siaran masih berjalan', 'lanjut'],
    [{ ruang: r, tahap: 'izin' }, 'Izinkan mikrofon', 'batal'],
    [{ ruang: r, tahap: 'sambung', gagal: '' }, 'Menyambungkan', 'batal'],
    [{ ruang: r, tahap: 'sambung', gagal: 'tidak-tersambung' }, 'Belum tersambung', 'batal'],
    [{ ruang: r, tahap: 'sambung', gagal: 'jaringan' }, 'Belum tersambung', 'batal'],
    [{ ruang: r, tahap: 'siar', mik: 'ok' }, 'Sedang siaran', 'siar'],
    [{ ruang: r, tahap: 'siar', mik: 'ok', bisu: true }, 'Mikrofon bisu', 'siar'],
    [{ ruang: r, tahap: 'siar', mik: 'senyap' }, 'Mikrofon tidak menangkap suara', 'siar'],
    [{ ruang: r, tahap: 'siar', mik: 'dipakai', bisu: true }, 'Mikrofon dipakai aplikasi lain', 'siar'],
    [{ ruang: r, tahap: 'ulang' }, 'Sambungan terputus', 'siar'],
    [{ ruang: r, tahap: 'siar', putus: true, bisu: true, mik: 'senyap' }, 'Sambungan terputus', 'siar'],
    [{ ruang: r, tahap: 'tutup' }, 'Mengakhiri siaran', ''],
    [{ ruang: r, tahap: 'diam', alasan: 'pemandu' }, 'Siaran selesai', 'mulai'],
    [{ ruang: r, tahap: 'diam', alasan: 'waktu' }, 'Siaran berhenti sendiri', 'mulai'],
    [{ ruang: r, tahap: 'diam', alasan: 'putus' }, 'Siaran dihentikan', 'mulai'],
    [{ ruang: r, tahap: 'diam', alasan: 'pindah' }, 'Siaran dilanjutkan dari HP lain', 'mulai'],
    [{ ruang: r, tahap: 'diam', alasan: 'izin-ditolak' }, 'Mikrofon belum diizinkan', 'mulai'],
    [{ ruang: r, tahap: 'diam', alasan: 'tanpa-rtc' }, 'Browser ini tidak bisa siaran', ''],
    [{ ruang: r, tahap: 'diam', alasan: 'belum-dipasang' }, 'Siaran tidak bisa dimulai', 'mulai'],
    [{ ruang: r, tahap: 'diam', alasan: 'tidak-tersambung' }, 'Siaran tidak bisa dimulai', 'mulai'],
  ];
  for (const [s, judul, tombol] of kasus) {
    const l = layarPandu(s);
    assert.deepEqual([l.judul, l.tombol], [judul, tombol], JSON.stringify(s));
    assert.ok(l.kata && l.kata.length <= 9 && l.rinci, judul);
  }
  assert.match(layarPandu({ ruang: r, tahap: 'diam', alasan: 'waktu' }).rinci, /^Batasnya 1 jam 30 menit sekali siaran/);
  // Saran pindah jaringan hanya muncul kalau memang jalur suaranya yang tidak tembus.
  const saran = (gagal) => /data seluler/.test(layarPandu({ ruang: r, tahap: 'sambung', gagal }).rinci);
  assert.deepEqual(['tidak-tersambung', 'jaringan', 'sfu'].map(saran), [true, false, false]);
  assert.deepEqual(['tidak-tersambung', 'jaringan', 'sfu'].map((g) => /data seluler/.test(kalimatGalat(g))), [true, false, false]);
});

test('galat server punya kalimat, dan yang tidak dikenal tidak dibocorkan mentah', () => {
  assert.equal(kalimatGalat('sandi'), 'Sandi pemandu salah.');
  assert.equal(kalimatGalat('pengaturan', 'BATAS_MENIT harus bilangan bulat 1 sampai 1440'), 'Pengaturan server salah: BATAS_MENIT harus bilangan bulat 1 sampai 1440.');
  assert.equal(kalimatGalat('entah'), 'Server sedang bermasalah. Coba lagi sebentar.');
});

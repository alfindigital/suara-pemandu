# Suara Pemandu

Satu orang bicara, satu rombongan mendengar di HP masing-masing. Untuk umroh, wisata kota, museum, dan kunjungan pabrik. Pemandu dan rombongan cukup membuka link di browser, tanpa aplikasi dan tanpa akun.

**Demo:** https://suara-pemandu.toolsbisnis.tech

Di demo itu, siapa pun yang punya kode bisa mendengar, tetapi membuat ruang perlu sandi pemandu. Cloudflare belum punya batas biaya untuk layanan suaranya, jadi demo tanpa sandi bisa dipakai orang iseng untuk menimbulkan tagihan. Untuk mencoba semuanya, pasang di akun Cloudflare sendiri.

## Cara pakai

1. Pemandu mengisi nama rombongan, lalu membagikan link, kode 8 angka, atau kode QR.
2. Rombongan membuka link dan menekan **Dengarkan**. Boleh sebelum pemandu mulai.
3. Pemandu menekan **Mulai siaran**. Suara masuk ke semua HP yang sudah menekan Dengarkan.

Kalau sinyal terputus, kedua pihak menyambung lagi sendiri. Siaran bisa dilanjutkan dari HP pemandu lain lewat link pemandu.

## Coba dulu dengan layar terkunci

Sebagian HP menghentikan suara dari browser saat layarnya mati. Aplikasi ini memakai dua cara putar supaya itu tidak terjadi, satu untuk iPhone mulai iOS 17.6 dan satu untuk HP lain. **Keduanya belum diuji di HP sungguhan dalam waktu lama.**

Uji sendiri dengan HP rombonganmu sebelum berangkat: tekan Dengarkan, kunci layar 10 menit, lalu buka lagi. Halaman pendengar menulis berapa lama layar mati dan berapa lama suara benar-benar masuk.

## Yang perlu diketahui

- **Layar HP pemandu harus menyala** selama siaran. Aplikasi meminta HP menahannya, tetapi mode hemat baterai bisa menolak.
- **Data pendengar sekitar 14 MB per jam.** Diukur di Chrome: suara Opus 24 kbps, 30 kbps termasuk bungkus paketnya.
- **Jaringan yang menahan UDP tidak bisa dipakai**, misalnya sebagian Wi-Fi kantor dan hotel. Pindah ke data seluler.
- **Siapa pun yang punya link atau kode bisa mendengar.** Kode terdiri dari 8 angka. Percobaan menebak diperlambat, bukan dicegah, jadi jangan pakai untuk pembicaraan rahasia.
- **Suara lewat server Cloudflare.** Aplikasi ini tidak merekam dan tidak menyimpannya.
- **Yang disimpan server:** nama ruang, sidik kunci pemandu, waktu siaran, dan jumlah detik mendengar per hari. Selama siaran ditambah nomor acak, nomor sambungan, dan waktu masuk tiap pendengar, yang dihapus saat siaran berakhir. Ruang dihapus sendiri setelah lama tidak dipakai.

## Pasang di akun Cloudflare sendiri

Perlu akun Cloudflare. Paket gratis cukup untuk mulai.

1. Buka [Realtime, Serverless SFU](https://dash.cloudflare.com/?to=/:account/realtime/sfu) di dasbor Cloudflare, lalu buat satu app. Simpan App ID dan App Secret. Secret hanya tampil sekali.
2. Tekan tombol di bawah, lalu isi App ID, App Secret, dan sandi pemandu karanganmu, minimal 12 karakter.
3. Buka alamat situsmu. Alamat yang baru dibuat kadang perlu satu menit sebelum menjawab. Untuk membuat ruang, pemandu mengetik sandi itu.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/alfindigital/suara-pemandu)

Lewat terminal, dengan Node 22 atau lebih baru:

```
git clone https://github.com/alfindigital/suara-pemandu
cd suara-pemandu
npx wrangler@latest deploy
npx wrangler@latest secret put REALTIME_APP_ID
npx wrangler@latest secret put REALTIME_APP_SECRET
npx wrangler@latest secret put SANDI_PEMANDU
```

### Batas yang bisa diatur

Ubah di `wrangler.jsonc`, bagian `vars`. Isian yang salah menghentikan server, supaya batas tidak hilang diam-diam.

| Nama | Bawaan | Artinya |
|---|---|---|
| `BUKA_UNTUK_UMUM` | `tidak` | `ya` berarti siapa pun bisa membuat ruang tanpa sandi. Baca bagian Biaya dulu |
| `BATAS_PENDENGAR` | 100 | Pendengar bersamaan di satu ruang |
| `BATAS_MENIT` | 240 | Lama sekali siaran sebelum berhenti sendiri |
| `BATAS_JAM_DENGAR` | 40000 | Jumlah jam mendengar semua ruang dalam 31 hari terakhir |
| `UMUR_RUANG_HARI` | 30 | Ruang dihapus setelah selama ini tidak dipakai |

### Biaya

Cloudflare Realtime memberi 1.000 GB gratis tiap bulan, lalu USD 0.05 per GB ([harga resmi](https://developers.cloudflare.com/realtime/sfu/platform/pricing/), dicek 23 Desember 2026). Batas bawaan 40.000 jam mendengar kira-kira 540 GB.

Jatah di aplikasi ini menghitung lama mendengar, bukan besar data. Orang yang mengubah halaman pemandu bisa mengirim data jauh lebih besar. Cloudflare bisa mengirim [pemberitahuan anggaran](https://developers.cloudflare.com/billing/manage/budget-alerts/), tetapi [batas biayanya](https://developers.cloudflare.com/billing/manage/spend-management/) belum mencakup Realtime. Jadi biarkan `BUKA_UNTUK_UMUM` tetap `tidak`, dan beri sandi pemandu hanya ke orang yang kamu percaya.

Paket gratis Workers punya batas harian. Kalau batas itu habis, layanan berhenti sampai besok, bukan menagih.

## Cara kerja

```
HP pemandu ──suara──> Cloudflare Realtime ──suara──> HP rombongan
     └──────── Worker + Durable Object ────────┘
        (kode ruang, izin, batas, kabar mulai dan bisu)
```

Satu Durable Object memegang satu ruang, satu lagi memegang jatah bersama. Tiga aturan yang menjaga tagihan, semuanya diikat tes:

1. Sambungan pendengar tidak pernah lebih banyak daripada tempat yang tercatat.
2. Setiap pendengar memesan jatah sampai siaran berakhir sebelum suaranya disambungkan.
3. Tempat dilepas hanya setelah suaranya dipastikan berhenti.

Tidak ada dependensi dan tidak ada langkah build. Halaman ada di `publik/`, server di `server/`.

## Menjalankan di komputer

```
cp .dev.vars.example .dev.vars   # lalu isi ketiga nilainya
npm start                        # http://localhost:8787
npm test                         # semua tes, dua zona waktu
```

Mikrofon hanya bisa dipakai di `localhost` atau alamat `https`.

## Kredit

Cara menjaga suara saat layar terkunci dipelajari dari [silent-disco](https://github.com/rundmt/silent-disco) oleh rundmt (MIT).

## Lisensi

MIT

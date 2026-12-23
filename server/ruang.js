// Aturan satu ruang. Tiga janji yang dijaga berkas ini dan diikat tes:
// 1. Sambungan pendengar yang menarik data tidak pernah lebih banyak daripada slot yang tercatat.
// 2. Setiap slot sudah memesan jatah sampai siaran berakhir sebelum sambungannya dibuat.
// 3. Slot baru dilepas setelah suaranya dipastikan berhenti.
import { acak, beberapa, samaSidik, sidik } from './umum.js';

const MENIT = 60_000;
const HARI = 24 * 60 * MENIT;
const CEK_TIAP = 5 * MENIT;
const SEKALI_CEK = 40; // paket gratis Workers membatasi 50 permintaan keluar per panggilan
const BATAS_JAWAB = MENIT;
const BATAS_SAMBUNG = 2 * MENIT;
const PEMANDU_HILANG = 5 * MENIT;
const COBA_TUTUP = 5;
const ALARM_SEMENIT = 20;
const JEDA_BISU = 300;
const BELUM_ADA_SUARA = ['not_found_track_error', 'empty_track_error'];

// Jeda sebelum penutupan yang gagal dicoba lagi: 5, 15, 45 detik, lalu 2 dan 7 menit.
const jedaTutup = (ke) => (ke ? 5_000 * 3 ** (ke - 1) : 1_000);

export class IntiRuang {
  constructor({ simpanan, sfu, kuota, batas, kabari, jam = Date.now }) {
    Object.assign(this, { simpanan, sfu, kuota, batas, kabari, jam });
    Object.assign(this, { r: null, giliran: new Map(), upaya: '', sapuLalu: 0, tanyaLalu: 0, bisuLalu: 0, menitAlarm: 0, alarmKe: 0 });
  }

  async muat() {
    this.r = (await this.simpanan.ambil()) ?? null;
    // Cloudflare membuang alarm yang gagal berkali-kali, misalnya saat jatah tulis harian habis atau pengaturannya salah.
    // Tanpa alarm, siaran tidak pernah berakhir sendiri. Karena itu dipasang lagi begitu server bangun.
    if (this.r && !(await this.simpanan.adaAlarm())) await this.#jadwal().catch((e) => this.#gagal(e));
  }

  async buat({ nama, sidik: s }) {
    const kini = this.jam();
    if (this.r && (this.r.siaran || this.r.habis > kini)) return { galat: 'terpakai' };
    this.r = { nama, sidik: s, habis: kini + this.batas.hari * HARI, siaran: null, calon: null, akhir: null, slot: {}, sisa: [] };
    await this.#simpan();
    await this.#jadwal();
    return { habis: this.r.habis };
  }

  keadaan(pemandu = false) {
    const { r, batas } = this;
    if (!r) return { galat: 'tidak-ada' };
    const s = r.siaran;
    return {
      nama: r.nama,
      jam: this.jam(),
      habis: r.habis,
      siaran: s && !s.tutup ? { nomor: s.nomor, bisu: s.bisu, putus: s.hilang > 0, mulai: s.mulai, habis: s.habis } : null,
      akhir: r.akhir,
      batas: { pendengar: batas.pendengar, menit: batas.menit },
      ...(pemandu && { pendengar: Object.values(r.slot).filter((p) => p.siap).length }),
    };
  }

  async cocok(kunci) {
    const { r } = this;
    return !!r && typeof kunci === 'string' && kunci.length <= 100 && samaSidik(await sidik(kunci), r.sidik);
  }

  // Pemandu mulai, menyambung lagi, atau pindah HP. Sumber barunya baru dicatat sebagai calon. Siaran yang sedang
  // berjalan tidak disentuh, jadi upaya yang gagal atau dibatalkan tidak memutus HP yang masih siaran.
  async siarkan(kunci, sdp, mid) {
    if (!this.r) return { galat: 'tidak-ada' };
    if (!(await this.cocok(kunci))) return { galat: 'kunci' };
    const { r } = this;
    const lama = r.siaran;
    if (lama && (lama.tutup || this.jam() >= lama.habis) && !(await this.#selesai('waktu'))) return { galat: 'sfu' };
    const nomor = acak(9);
    this.upaya = nomor;
    let sesi;
    let jawaban;
    try {
      sesi = await this.sfu.sesi();
      jawaban = await this.sfu.terbitkan(sesi, sdp, mid);
    } catch (e) {
      return this.#gagal(e);
    }
    // Calon yang batal tidak perlu ditutup: tidak ada pendengar di sana, dan browsernya memutus sendiri.
    if (this.upaya !== nomor || this.r !== r) return { galat: 'berganti' };
    r.calon = { nomor, sesi, mid };
    await this.#simpan();
    return { nomor, sdp: jawaban.sdp };
  }

  // Dipanggil setelah browser pemandu benar-benar mengirim suara. Baru saat ini calon menggantikan sumber lama
  // dan pendengar diajak masuk. Menyambung lagi tidak memperpanjang batas waktu.
  async siap(kunci, nomor, bisu = false) {
    if (!this.r) return { galat: 'tidak-ada' };
    if (!(await this.cocok(kunci))) return { galat: 'kunci' };
    const { r } = this;
    const { calon, siaran: lama } = r;
    if (!calon || calon.nomor !== nomor) return { galat: 'berganti' };
    const kini = this.jam();
    const { mulai, habis, ragu } = lama ?? { mulai: kini, habis: kini + this.batas.menit * MENIT, ragu: false };
    this.upaya = ''; // HP lain yang sedang menyambung harus bertanya dulu, tidak langsung merebut
    r.siaran = { ...calon, mulai, habis, ragu, bisu, hilang: 0, tutup: 0 };
    Object.assign(r, { calon: null, akhir: null, habis: Math.max(r.habis, kini + this.batas.hari * HARI) });
    // Sumber lama ditutup alarm sedetik lagi, bukan ditunggu di sini. Cloudflare baru menjawab setelah 5 detik kalau
    // HP-nya sudah pergi, dan selama itu rombongan tidak mendengar apa-apa. Kalau menumpuk, baru ditunggu.
    if (lama) r.sisa.push({ sesi: lama.sesi, mid: lama.mid, coba: 0 });
    await this.#simpan();
    await this.#jadwal();
    this.kabari('semua');
    if (r.sisa.length > 4) await this.#buangSisa();
    return this.keadaan(true);
  }

  // Tiap perubahan menulis penyimpanan dan mengabari semua orang, jadi yang terlalu rapat ditolak (false).
  async bisu(nilai) {
    const kini = this.jam();
    if (kini - this.bisuLalu < JEDA_BISU) return false;
    this.bisuLalu = kini;
    const s = this.r?.siaran;
    if (s && s.bisu !== nilai) {
      s.bisu = nilai;
      await this.#simpan();
      this.kabari('semua');
    }
    return true;
  }

  async akhiri(kunci) {
    if (!this.r) return { galat: 'tidak-ada' };
    if (!(await this.cocok(kunci))) return { galat: 'kunci' };
    await this.#selesai('pemandu');
    return this.keadaan(true);
  }

  async dengar(id) {
    const r = this.r;
    if (!r) return { galat: 'tidak-ada' };
    const s = r.siaran;
    const masihSama = () => this.r === r && r.siaran === s && !s.tutup;
    if (!s || s.tutup || this.jam() >= s.habis) return { galat: 'belum-siaran' };

    let p = typeof id === 'string' && Object.hasOwn(r.slot, id) ? r.slot[id] : null;
    const baru = !p;
    if (baru) {
      if (this.#penuh()) await this.#sapuKalauPerlu();
      if (!masihSama()) return { galat: 'berganti' };
      if (this.#penuh()) return { galat: 'penuh' };
      const kini = this.jam();
      const detik = Math.ceil((s.habis - kini) / 1000);
      id = acak(18);
      p = { hari: '', sampai: s.habis, sejak: kini, cek: kini, sesi: '', mid: '', dijawab: false, siap: false };
      r.slot[id] = p;
      const pesan = await this.kuota.pesan(detik).catch((e) => { this.#gagal(e); return { ok: false, galat: 'sfu' }; });
      if (!pesan.ok) {
        delete r.slot[id];
        return { galat: pesan.galat || 'kuota' };
      }
      if (r.slot[id] !== p) {
        await this.#kembalikan({ [pesan.hari]: detik });
        return { galat: 'berganti' };
      }
      p.hari = pesan.hari;
    }

    const tanda = Symbol(id);
    this.giliran.set(id, tanda);
    const masihGiliran = () => masihSama() && r.slot[id] === p && this.giliran.get(id) === tanda;
    let sesi;
    let tawaran;
    try {
      if (p.dijawab && !(await this.#pastiTutup(p.sesi, p.mid))) return { galat: 'sfu' };
      if (!masihGiliran()) return { galat: 'berganti' };
      Object.assign(p, { dijawab: false, siap: false, sesi: '', mid: '', sejak: this.jam() });
      sesi = await this.sfu.sesi();
      tawaran = await this.sfu.langgan(sesi, s.sesi);
    } catch (e) {
      if (baru && r.slot[id] === p) await this.#lepas([id]);
      if (!BELUM_ADA_SUARA.includes(e.kode)) return this.#gagal(e);
      if (masihSama()) await this.#tanyaKalauPerlu(s);
      return { galat: 'belum-suara' };
    }
    if (!masihGiliran()) return { galat: 'berganti' };
    this.giliran.delete(id);
    const kini = this.jam();
    Object.assign(p, { sesi, mid: tawaran.mid, sejak: kini, cek: kini });
    await this.#simpan();
    return { slot: id, sdp: tawaran.sdp, nomor: s.nomor };
  }

  async jawab(id, sdp) {
    const r = this.r;
    const p = r && typeof id === 'string' && Object.hasOwn(r.slot, id) ? r.slot[id] : null;
    if (!p?.sesi || p.dijawab) return { galat: 'berganti' };
    const { sesi } = p;
    p.dijawab = true; // dicatat sebelum dikirim: sejak detik ini sesi bisa menarik data
    await this.#simpan();
    try {
      await this.sfu.jawab(sesi, sdp);
    } catch (e) {
      return this.#gagal(e);
    }
    if (r.slot[id] !== p || p.sesi !== sesi) return { galat: 'berganti' };
    Object.assign(p, { siap: true, cek: this.jam() });
    await this.#simpan();
    this.kabari('pemandu');
    return { ok: true };
  }

  async pergi(id) {
    const r = this.r;
    const p = r && typeof id === 'string' && Object.hasOwn(r.slot, id) ? r.slot[id] : null;
    if (!p) return { ok: true };
    const { sesi } = p;
    if (p.dijawab && !(await this.#pastiTutup(sesi, p.mid))) return { ok: false };
    if (r.slot[id] === p && p.sesi === sesi) {
      await this.#lepas([id]);
      this.kabari('pemandu');
    }
    return { ok: true };
  }

  async alarm() {
    const { r } = this;
    if (!r) return;
    const menit = Math.floor(this.jam() / MENIT);
    if (menit !== this.menitAlarm) Object.assign(this, { menitAlarm: menit, alarmKe: 0 });
    this.alarmKe += 1;
    if (this.alarmKe === ALARM_SEMENIT + 1) console.error('ruang: alarm terlalu sering, dijarangkan');
    const s = r.siaran;
    if (!s && this.jam() >= r.habis) {
      this.r = null;
      await this.simpanan.hapus();
      this.kabari('hapus');
      return;
    }
    // Hanya alarm yang menghitung percobaan. Tombol yang ditekan berulang kali tidak boleh menghabiskannya.
    for (const x of r.sisa.slice(0, 4)) x.coba += 1;
    if (s?.tutup) {
      s.tutup += 1;
      await this.#padamkan();
    } else if (s && this.jam() >= s.habis) await this.#selesai('waktu');
    else {
      await this.#buangSisa();
      if (s) await this.#periksaPemandu(s);
      if (s && r.siaran === s && !s.tutup) await this.#sapu();
    }
    await this.#jadwal();
  }

  #simpan() {
    return this.simpanan.simpan(this.r);
  }

  #gagal(e) {
    console.error(`ruang: ${e.message}`);
    return { galat: 'sfu' };
  }

  #penuh() {
    return Object.keys(this.r.slot).length >= this.batas.pendengar;
  }

  async #pastiTutup(sesi, mid) {
    try {
      return (await this.sfu.tutup(sesi, mid)) || (await this.sfu.cek(sesi)) === 'mati';
    } catch (e) {
      this.#gagal(e);
      return false;
    }
  }

  // Sumber suara ditutup lebih dulu. Itu menghentikan suara ke semua pendengar sekaligus.
  async #selesai(sebab) {
    const { r } = this;
    const s = r.siaran;
    const baru = !!s && !s.tutup;
    // Upaya menyambung yang masih berjalan tidak boleh menghidupkan siaran lagi.
    this.upaya = '';
    r.calon = null;
    if (baru) {
      s.tutup = 1;
      r.akhir = { sebab, jam: this.jam() };
    }
    // Penyimpanan yang menolak, misalnya karena jatah harian habis, tidak boleh menahan suara dipadamkan.
    await this.#simpan().catch((e) => this.#gagal(e));
    if (baru) this.kabari('semua');
    return s ? this.#padamkan() : true;
  }

  async #padamkan() {
    const { r } = this;
    const s = r.siaran;
    // Setelah pemandu menyambung ulang, sebagian pendengar masih menempel di sumber lama. Itu juga harus padam.
    const beres = (await Promise.all([this.#pastiTutup(s.sesi, s.mid), this.#buangSisa()])).every(Boolean);
    if (r.siaran !== s) return true;
    if (!beres && s.tutup <= COBA_TUTUP) {
      await this.#simpan();
      await this.#jadwal();
      return false;
    }
    if (!beres) console.error('ruang: penutupan siaran tidak terkonfirmasi, dilepas');
    r.siaran = null;
    await this.#lepas(Object.keys(r.slot), beres && !s.ragu);
    await this.#jadwal();
    return true;
  }

  // Kalau suaranya belum pasti berhenti, sisa pesanannya tidak dikembalikan.
  async #lepas(daftar, pasti = true) {
    const kini = this.jam();
    const perHari = {};
    for (const id of daftar) {
      const p = this.r.slot[id];
      if (!p) continue;
      delete this.r.slot[id];
      this.giliran.delete(id);
      const sisa = Math.floor((p.sampai - kini) / 1000);
      if (p.hari) perHari[p.hari] = (perHari[p.hari] || 0) + (pasti ? sisa : Math.min(0, sisa));
    }
    await this.#simpan();
    await this.#kembalikan(perHari);
  }

  // Gagal mengembalikan berarti jatah terhitung lebih banyak, bukan lebih sedikit. Itu arah yang aman.
  async #kembalikan(perHari) {
    if (!Object.keys(perHari).length) return;
    await this.kuota.kembali(perHari).catch((e) => this.#gagal(e));
  }

  async #periksaPemandu(s) {
    const hasil = await this.sfu.cek(s.sesi).catch(() => 'ragu');
    if (this.r?.siaran !== s || s.tutup || hasil === 'ragu') return;
    const kini = this.jam();
    if (hasil !== 'hidup' && s.hilang && kini - s.hilang >= PEMANDU_HILANG) {
      await this.#selesai('putus');
      return;
    }
    const berubah = (hasil === 'hidup') === s.hilang > 0;
    if (!berubah) return;
    s.hilang = hasil === 'hidup' ? 0 : kini;
    await this.#simpan();
    await this.#jadwal();
    this.kabari('semua');
  }

  // Alarm hanya memeriksa pemandu tiap 5 menit. Pendengar yang tidak menemukan suaranya tahu lebih cepat.
  async #tanyaKalauPerlu(s) {
    if (this.jam() - this.tanyaLalu < 10_000) return;
    this.tanyaLalu = this.jam();
    await this.#periksaPemandu(s);
  }

  // Ruang penuh bisa ditanya berkali-kali. Pemeriksaan ke Cloudflare cukup sekali tiap 10 detik.
  async #sapuKalauPerlu() {
    if (this.jam() - this.sapuLalu < 10_000) return;
    this.sapuLalu = this.jam();
    await this.#sapu();
  }

  // Android memutus WebSocket saat layar terkunci padahal suaranya jalan.
  // Karena itu yang ditanya Cloudflare, bukan WebSocket.
  async #sapu() {
    const { r } = this;
    const daftar = Object.entries(r.slot).sort(([, a], [, b]) => a.cek - b.cek).slice(0, SEKALI_CEK);
    const lepas = [];
    const macet = [];
    await beberapa(daftar, 6, async ([id, p]) => {
      const { sesi, mid, dijawab } = p;
      const catatan = { id, p, sesi, mid, dijawab };
      if (!dijawab) {
        if (this.jam() - p.sejak > BATAS_JAWAB) lepas.push(catatan);
        return;
      }
      const hasil = await this.sfu.cek(sesi).catch(() => 'ragu');
      const kini = this.jam();
      if (hasil === 'mati') lepas.push(catatan);
      else if (hasil === 'belum' && kini - p.sejak > BATAS_SAMBUNG) macet.push(catatan);
      if (hasil !== 'ragu' && p.sesi === sesi) p.cek = kini;
    });
    // Yang belum juga tersambung masih bisa tersambung belakangan. Jalurnya ditutup dulu, baru slotnya dilepas.
    for (const x of macet.slice(0, 4)) if (await this.#pastiTutup(x.sesi, x.mid)) lepas.push(x);
    // Selama menunggu tadi, pendengar bisa sudah menjawab atau menyambung ulang. Yang berubah tidak dilepas.
    const benar = lepas.filter(({ id, p, sesi, dijawab }) => r.slot[id] === p && p.sesi === sesi && p.dijawab === dijawab).map(({ id }) => id);
    if (!benar.length) return;
    await this.#lepas(benar);
    this.kabari('pemandu');
  }

  // Sumber suara lama, misalnya setelah pemandu menyambung ulang atau pindah HP.
  async #buangSisa() {
    const { r } = this;
    if (!r.sisa.length) return true;
    await beberapa(r.sisa.slice(0, 4), 4, async (x) => {
      if (!(await this.#pastiTutup(x.sesi, x.mid))) {
        if (x.coba <= COBA_TUTUP) return;
        console.error('ruang: sumber lama tidak terkonfirmasi padam, dilepas');
        // Sebagian pendengar mungkin masih mendengarnya, jadi sisa pesanan siaran ini tidak dikembalikan ke jatah.
        if (r.siaran) r.siaran.ragu = true;
      }
      r.sisa = r.sisa.filter((y) => y !== x);
    });
    await this.#simpan();
    return !r.sisa.length;
  }

  async #jadwal() {
    const { r } = this;
    if (!r) return;
    const kini = this.jam();
    const s = r.siaran;
    let kapan = r.habis;
    if (s) kapan = s.tutup ? kini + jedaTutup(s.tutup) : Math.min(s.habis, kini + CEK_TIAP);
    if (r.sisa.length) kapan = Math.min(kapan, kini + jedaTutup(Math.min(...r.sisa.map((x) => x.coba))));
    // Pemutus arus: alarm yang terpanggil terlalu sering berarti ada putaran yang salah, jadi dipaksa berjarak.
    const jarak = this.alarmKe > ALARM_SEMENIT ? CEK_TIAP : 1_000;
    await this.simpanan.alarm(Math.max(kapan, kini + jarak));
  }
}

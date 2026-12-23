// Aturan satu ruang. Tiga janji yang dijaga berkas ini dan diikat tes:
// 1. Sambungan pendengar yang menarik data tidak pernah lebih banyak daripada slot yang tercatat.
// 2. Setiap slot sudah memesan jatah sampai siaran berakhir sebelum sambungannya dibuat.
// 3. Slot baru dilepas setelah suaranya dipastikan berhenti.
import { acak, beberapa, samaSidik, sidik } from './umum.js';

const MENIT = 60_000;
const HARI = 24 * 60 * MENIT;
const CEK_TIAP = MENIT;
const SEKALI_CEK = 40; // paket gratis Workers membatasi 50 permintaan keluar per panggilan
const BATAS_JAWAB = MENIT;
const BATAS_SAMBUNG = 2 * MENIT;
const PEMANDU_HILANG = 5 * MENIT;
const COBA_TUTUP = 30;
const BELUM_ADA_SUARA = ['not_found_track_error', 'empty_track_error'];

export class IntiRuang {
  constructor({ simpanan, sfu, kuota, batas, kabari, jam = Date.now }) {
    Object.assign(this, { simpanan, sfu, kuota, batas, kabari, jam });
    this.r = null;
    this.giliran = new Map();
    this.sapuLalu = 0;
  }

  async muat() {
    this.r = (await this.simpanan.ambil()) ?? null;
  }

  async buat({ nama, sidik: s }) {
    const kini = this.jam();
    if (this.r && (this.r.siaran || this.r.habis > kini)) return { galat: 'terpakai' };
    this.r = { nama, sidik: s, habis: kini + this.batas.hari * HARI, siaran: null, akhir: null, slot: {}, sisa: [] };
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
      siaran: s && !s.tutup ? { nomor: s.nomor, aktif: s.aktif, bisu: s.bisu, putus: s.hilang > 0, mulai: s.mulai, habis: s.habis } : null,
      akhir: r.akhir,
      batas: { pendengar: batas.pendengar, menit: batas.menit },
      ...(pemandu && { pendengar: Object.values(r.slot).filter((p) => p.siap).length }),
    };
  }

  async cocok(kunci) {
    return !!this.r && typeof kunci === 'string' && kunci.length <= 100 && samaSidik(await sidik(kunci), this.r.sidik);
  }

  // Pemandu mulai, atau menyambung lagi. Menyambung lagi tidak memperpanjang batas waktu.
  async siarkan(kunci, sdp, mid) {
    if (!this.r) return { galat: 'tidak-ada' };
    if (!(await this.cocok(kunci))) return { galat: 'kunci' };
    const r = this.r;
    const nomor = acak(9);
    this.percobaan = nomor;
    if (r.siaran && (r.siaran.tutup || this.jam() >= r.siaran.habis) && !(await this.#selesai('waktu'))) return { galat: 'sfu' };
    let sesi;
    let jawaban;
    try {
      sesi = await this.sfu.sesi();
      jawaban = await this.sfu.terbitkan(sesi, sdp, mid);
    } catch (e) {
      return this.#gagal(e);
    }
    if (this.percobaan !== nomor || this.r !== r || r.siaran?.tutup) {
      if (this.r) await this.#sisihkan(sesi, mid);
      return { galat: 'berganti' };
    }
    const kini = this.jam();
    const lama = r.siaran;
    const habis = lama?.habis ?? kini + this.batas.menit * MENIT;
    r.siaran = { nomor, sesi, mid, mulai: lama?.mulai ?? kini, habis, aktif: false, bisu: false, hilang: 0, tutup: 0 };
    if (lama) await this.#sisihkan(lama.sesi, lama.mid);
    else {
      await this.#simpan();
      await this.#jadwal();
    }
    return { nomor, sdp: jawaban.sdp, habis };
  }

  // Dipanggil setelah browser pemandu benar-benar mengirim suara. Baru saat ini pendengar diajak masuk.
  async siap(kunci, nomor) {
    if (!this.r) return { galat: 'tidak-ada' };
    if (!(await this.cocok(kunci))) return { galat: 'kunci' };
    const s = this.r.siaran;
    if (!s || s.tutup || s.nomor !== nomor) return { galat: 'berganti' };
    Object.assign(s, { aktif: true, hilang: 0 });
    this.r.akhir = null;
    this.r.habis = Math.max(this.r.habis, this.jam() + this.batas.hari * HARI);
    await this.#simpan();
    this.kabari('semua');
    return this.keadaan(true);
  }

  async bisu(nilai) {
    const s = this.r?.siaran;
    if (!s || s.bisu === nilai) return;
    s.bisu = nilai;
    await this.#simpan();
    this.kabari('semua');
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
    if (!s?.aktif || s.tutup || this.jam() >= s.habis) return { galat: 'belum-siaran' };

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
      Object.assign(p, { dijawab: false, siap: false, sesi: '', mid: '' });
      sesi = await this.sfu.sesi();
      tawaran = await this.sfu.langgan(sesi, s.sesi);
    } catch (e) {
      if (baru && r.slot[id] === p) await this.#lepas([id]);
      return BELUM_ADA_SUARA.includes(e.kode) ? { galat: 'belum-suara' } : this.#gagal(e);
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
    const s = r.siaran;
    if (!s && this.jam() >= r.habis) {
      this.r = null;
      await this.simpanan.hapus();
      this.kabari('hapus');
      return;
    }
    if (s?.tutup) await this.#padamkan();
    else if (s && this.jam() >= s.habis) await this.#selesai('waktu');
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
    const s = this.r.siaran;
    if (!s) return true;
    if (!s.tutup) {
      Object.assign(s, { tutup: 1, aktif: false });
      this.r.akhir = { sebab, jam: this.jam() };
      await this.#simpan();
      this.kabari('semua');
    }
    return this.#padamkan();
  }

  async #padamkan() {
    const { r } = this;
    const s = r.siaran;
    // Setelah pemandu menyambung ulang, sebagian pendengar masih menempel di sumber lama. Itu juga harus padam.
    const beres = (await Promise.all([this.#pastiTutup(s.sesi, s.mid), this.#buangSisa()])).every(Boolean);
    if (r.siaran !== s) return true;
    if (!beres && s.tutup < COBA_TUTUP) {
      s.tutup += 1;
      await this.#simpan();
      await this.#jadwal();
      return false;
    }
    if (!beres) console.error('ruang: penutupan siaran tidak terkonfirmasi, dilepas');
    r.siaran = null;
    await this.#lepas(Object.keys(r.slot));
    await this.#jadwal();
    return true;
  }

  async #lepas(daftar) {
    const kini = this.jam();
    const perHari = {};
    for (const id of daftar) {
      const p = this.r.slot[id];
      if (!p) continue;
      delete this.r.slot[id];
      this.giliran.delete(id);
      if (p.hari) perHari[p.hari] = (perHari[p.hari] || 0) + Math.floor((p.sampai - kini) / 1000);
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
    this.kabari('semua');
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

  // Sumber suara yang diganti ditutup alarm sedetik lagi, bukan ditunggu di sini. Cloudflare baru menjawab setelah
  // 5 detik kalau HP-nya sudah pergi, dan selama itu rombongan tidak mendengar apa-apa. Kalau menumpuk, baru ditunggu.
  async #sisihkan(sesi, mid) {
    this.r.sisa.push({ sesi, mid, coba: 0 });
    if (this.r.sisa.length > 4) await this.#buangSisa();
    else await this.#simpan();
    await this.#jadwal();
  }

  // Sumber suara lama, misalnya setelah pemandu menyambung ulang atau pindah HP.
  async #buangSisa() {
    const { r } = this;
    for (const x of r.sisa.slice(0, 4)) {
      x.coba += 1;
      if ((await this.#pastiTutup(x.sesi, x.mid)) || x.coba >= COBA_TUTUP) r.sisa = r.sisa.filter((y) => y !== x);
    }
    await this.#simpan();
    return !r.sisa.length;
  }

  async #jadwal() {
    const { r } = this;
    if (!r) return;
    const kini = this.jam();
    const s = r.siaran;
    let kapan = r.habis;
    if (s?.tutup || r.sisa.length) kapan = kini + Math.min(MENIT, 5_000 * (s?.tutup || r.sisa[0].coba));
    else if (s) kapan = Math.min(s.habis, kini + CEK_TIAP);
    await this.simpanan.alarm(Math.max(kapan, kini + 1_000));
  }
}

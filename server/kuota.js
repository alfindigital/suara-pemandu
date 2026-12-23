// Penjaga tagihan. Yang dihitung detik mendengar, dijumlah untuk 31 tanggal terakhir,
// jadi satu bulan tagihan mana pun tidak bisa melewati batas.
const HARI = 86_400_000;
const tanggal = (ms) => new Date(ms).toISOString().slice(0, 10);

export class IntiKuota {
  constructor({ simpanan, batasDetik, jam = Date.now }) {
    Object.assign(this, { simpanan, batasDetik, jam, pakai: {} });
  }

  async muat() {
    this.pakai = (await this.simpanan.ambil()) ?? {};
  }

  terpakai() {
    const tertua = tanggal(this.jam() - 30 * HARI);
    for (const hari of Object.keys(this.pakai)) if (hari < tertua) delete this.pakai[hari];
    return Object.values(this.pakai).reduce((a, b) => a + b, 0);
  }

  async pesan(detik) {
    if (!(detik > 0) || this.terpakai() + detik > this.batasDetik) return { ok: false };
    const hari = tanggal(this.jam());
    this.pakai[hari] = (this.pakai[hari] || 0) + detik;
    await this.simpanan.simpan(this.pakai);
    return { ok: true, hari };
  }

  // Angka minus berarti pemakaian melewati pesanan, jadi ditagihkan.
  async kembali(perHari) {
    for (const [hari, detik] of Object.entries(perHari)) {
      if (hari in this.pakai) this.pakai[hari] = Math.max(0, this.pakai[hari] - detik);
    }
    await this.simpanan.simpan(this.pakai);
  }
}

// Penghubung ke Cloudflare Realtime. App Secret hanya dipakai di sini dan tidak pernah dikirim ke browser.
const DASAR = 'https://rtc.live.cloudflare.com/v1';
const JALUR = 'suara';

export class GalatSfu extends Error {
  constructor(langkah, status, kode) {
    super(`${langkah}: ${status} ${kode || 'tanpa kode'}`);
    this.kode = kode || '';
  }
}

export class Sfu {
  constructor({ app, rahasia, dasar, ambil }) {
    this.alamat = `${dasar || DASAR}/apps/${app}`;
    this.rahasia = rahasia;
    this.ambil = ambil || ((...a) => fetch(...a));
  }

  async minta(metode, jalur, isi) {
    const r = await this.ambil(this.alamat + jalur, {
      method: metode,
      headers: { Authorization: `Bearer ${this.rahasia}`, ...(isi && { 'Content-Type': 'application/json' }) },
      body: isi && JSON.stringify(isi),
      signal: AbortSignal.timeout(10_000),
    });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  }

  async sesi() {
    const { status, data } = await this.minta('POST', '/sessions/new');
    if (!data.sessionId) throw new GalatSfu('sesi', status, data.errorCode);
    return data.sessionId;
  }

  async #jalur(langkah, sesi, isi, jenis) {
    const { status, data } = await this.minta('POST', `/sessions/${sesi}/tracks/new`, isi);
    const jalur = data.tracks?.[0];
    const kode = jalur?.errorCode || data.errorCode;
    if (kode || !jalur || data.sessionDescription?.type !== jenis) throw new GalatSfu(langkah, status, kode);
    return { sdp: data.sessionDescription.sdp, mid: jalur.mid };
  }

  terbitkan(sesi, sdp, mid) {
    return this.#jalur('terbitkan', sesi, {
      sessionDescription: { type: 'offer', sdp },
      tracks: [{ location: 'local', mid, trackName: JALUR }],
    }, 'answer');
  }

  langgan(sesi, sumber) {
    return this.#jalur('langgan', sesi, { tracks: [{ location: 'remote', sessionId: sumber, trackName: JALUR }] }, 'offer');
  }

  async jawab(sesi, sdp) {
    const { status, data } = await this.minta('PUT', `/sessions/${sesi}/renegotiate`, { sessionDescription: { type: 'answer', sdp } });
    if (status !== 200 || data.errorCode) throw new GalatSfu('jawab', status, data.errorCode);
  }

  // true hanya kalau suara di jalur itu dipastikan berhenti.
  async tutup(sesi, mid) {
    const { status, data } = await this.minta('PUT', `/sessions/${sesi}/tracks/close`, { tracks: [{ mid }], force: true });
    if (status === 410) return true;
    const kode = data.tracks?.[0]?.errorCode;
    return status === 200 && !data.errorCode && (!kode || kode === 'close_track_error');
  }

  async cek(sesi) {
    const { status } = await this.minta('GET', `/sessions/${sesi}`);
    return { 200: 'hidup', 410: 'mati', 425: 'belum' }[status] || 'ragu';
  }
}

import { after } from 'node:test';
import assert from 'node:assert/strict';
import { GalatSfu } from '../server/sfu.js';

// Server mencatat setiap galat yang ditangkapnya. Gangguan Cloudflare tiruan memang disengaja, jadi disaring.
// Catatan lain harus diambil oleh tes yang mengharapkannya. Kalau tidak, salah ketik di server lolos sebagai gangguan.
const catatan = [];
console.error = (teks) => { if (!teks.endsWith(' 503 temporarily_unavailable_error')) catatan.push(teks); };
export const ambilCatatan = () => catatan.splice(0);
after(() => assert.deepEqual(catatan, [], 'server mencatat galat yang tidak diduga'));

export const simpananMap = () => {
  let isi;
  const s = {
    kapan: null,
    ambil: async () => structuredClone(isi),
    simpan: async (x) => { isi = structuredClone(x); },
    hapus: async () => { isi = undefined; s.kapan = null; s.dihapus = true; },
    alarm: async (t) => { s.kapan = t; },
    adaAlarm: async () => s.kapan !== null,
  };
  return s;
};

// Cloudflare tiruan. Yang ditiru aturannya: sesi baru belum tersambung, jalur bisa ditutup paksa,
// dan suara hanya mengalir kalau pendengar tersambung, jalurnya terbuka, dan sumbernya hidup.
export class SfuTiruan {
  constructor({ tunda = async () => {}, rusak = () => false } = {}) {
    Object.assign(this, { tunda, rusak, semua: new Map(), nomor: 0, panggilan: 0 });
  }

  async #lewat(langkah) {
    this.panggilan += 1;
    await this.tunda(langkah);
    if (this.rusak(langkah)) throw new GalatSfu(langkah, 503, 'temporarily_unavailable_error');
  }

  async sesi() {
    await this.#lewat('sesi');
    this.nomor += 1;
    const id = `sesi-${this.nomor}`;
    this.semua.set(id, { status: 'belum', terbuka: false, sumber: null });
    return id;
  }

  async terbitkan(id, sdp, mid) {
    await this.#lewat('terbitkan');
    Object.assign(this.semua.get(id), { terbuka: true, status: 'hidup' });
    return { sdp: `jawaban untuk ${sdp}`, mid };
  }

  async langgan(id, sumber) {
    await this.#lewat('langgan');
    const s = this.semua.get(sumber);
    if (s?.status !== 'hidup' || !s.terbuka) throw new GalatSfu('langgan', 200, 'not_found_track_error');
    Object.assign(this.semua.get(id), { terbuka: true, sumber });
    return { sdp: `tawaran ${id}`, mid: '0' };
  }

  async jawab(id) {
    await this.#lewat('jawab');
    const s = this.semua.get(id);
    if (s.dijawab) throw new GalatSfu('jawab', 406, 'invalid_session_description');
    s.dijawab = true;
    if (!s.lambat) s.status = 'hidup';
  }

  async tutup(id) {
    await this.#lewat('tutup');
    this.semua.get(id).terbuka = false;
    return true;
  }

  async cek(id) {
    await this.#lewat('cek');
    return this.semua.get(id).status;
  }

  // Sesi pendengar yang sedang menerima suara sungguhan, dan karena itu dihitung Cloudflare.
  mengalir() {
    return [...this.semua].filter(([, s]) => {
      const sumber = s.sumber && this.semua.get(s.sumber);
      return s.status === 'hidup' && s.terbuka && sumber?.status === 'hidup' && sumber.terbuka;
    }).map(([id]) => id);
  }
}

export const TAWARAN = [
  'v=0', 'o=- 4611731400430051336 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'a=extmap-allow-mixed', 'a=msid-semantic: WMS',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111 63 9 0 8 13 110 126', 'c=IN IP4 0.0.0.0', 'a=rtcp:9 IN IP4 0.0.0.0', 'a=ice-ufrag:abcd', 'a=ice-pwd:0123456789012345678901',
  'a=ice-options:trickle', 'a=fingerprint:sha-256 00:11', 'a=setup:actpass', 'a=mid:0', 'a=extmap:1 urn:ietf:params:rtp-hdrext:ssrc-audio-level',
  'a=sendonly', 'a=msid:- 8c1b', 'a=rtcp-mux', 'a=rtcp-rsize', 'a=rtpmap:111 opus/48000/2', 'a=rtcp-fb:111 transport-cc', 'a=fmtp:111 minptime=10;useinbandfec=1',
  'a=rtpmap:63 red/48000/2', 'a=fmtp:63 111/111', 'a=rtpmap:9 G722/8000', 'a=rtpmap:0 PCMU/8000', 'a=rtpmap:8 PCMA/8000', 'a=rtpmap:13 CN/8000',
  'a=rtpmap:110 telephone-event/48000', 'a=rtpmap:126 telephone-event/8000', 'a=ssrc:1 cname:x', '',
].join('\r\n');

// Sambungan suara ke Cloudflare Realtime. Satu sambungan untuk satu suara, searah.
import { tidur } from './umum.js';

const SETELAN = { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], bundlePolicy: 'max-bundle' };

export const bisaRtc = () => typeof RTCPeerConnection === 'function';
export const galat = (kode) => Object.assign(new Error(kode), { galat: kode });

function tersambung(pc, batas = 15_000) {
  return new Promise((beres, gagal) => {
    const waktu = setTimeout(() => gagal(galat('tidak-tersambung')), batas);
    const cek = () => {
      if (pc.connectionState === 'connected') beres();
      else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') gagal(galat('tidak-tersambung'));
      else return;
      clearTimeout(waktu);
      pc.removeEventListener('connectionstatechange', cek);
    };
    pc.addEventListener('connectionstatechange', cek);
    cek();
  });
}

async function dengan(kerja) {
  const pc = new RTCPeerConnection(SETELAN);
  try {
    return await kerja(pc);
  } catch (e) {
    pc.close();
    throw e;
  }
}

const periksa = (d) => {
  if (d.galat) throw galat(d.galat);
  return d;
};

// Pemandu. `kirim(sdp)` mengantar tawaran ke server dan mengembalikan { sdp, nomor, habis }.
export const terbitkan = (trek, kirim) => dengan(async (pc) => {
  pc.addTransceiver(trek, { direction: 'sendonly' });
  await pc.setLocalDescription(await pc.createOffer());
  const { sdp, nomor } = periksa(await kirim(pc.localDescription.sdp));
  await pc.setRemoteDescription({ type: 'answer', sdp });
  await tersambung(pc);
  return { pc, nomor };
});

// Pendengar. `sdp` tawaran dari server, `kirim(sdp)` mengantar jawabannya.
export const langgan = (sdp, kirim, saatSuara) => dengan(async (pc) => {
  pc.addEventListener('track', (e) => saatSuara(e.streams[0] || new MediaStream([e.track])));
  await pc.setRemoteDescription({ type: 'offer', sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  periksa(await kirim(pc.localDescription.sdp));
  await tersambung(pc);
  return pc;
});

// Dipakai saat suara putus. Kalau internet hilang di bawah 15 detik, sambungan lama biasanya hidup lagi sendiri.
// Jadi sambungan itu diawasi sambil menanyai server. `paket` hitungan paket saat putus, `tanya()` benar kalau server terjangkau.
// Hasilnya 'hidup', 'baru' (server terjangkau, buat sambungan baru), atau 'batal'.
export async function tungguPulih(pc, { paket, tanya, batal, tunda = 0 }) {
  let terjangkau = 0; // jam server pertama kali menjawab
  let nanti = Date.now() + tunda;
  let ke = 0;
  while (!batal()) {
    const status = pc ? pc.connectionState : 'closed';
    if (status === 'connected' && (await ukur(pc)).paket > paket) return 'hidup';
    const berharap = status === 'connected' || status === 'disconnected';
    if (terjangkau && (!berharap || Date.now() - terjangkau > 1_000)) return 'baru';
    if (!terjangkau && Date.now() >= nanti) {
      // Di daerah tanpa sinyal, pertanyaan sering menggantung. Yang baru dikirim tanpa menunggu yang lama gagal.
      ke += 1;
      nanti = Date.now() + Math.min(10_000, 2_500 + 500 * ke);
      tanya().then((ya) => { if (ya) terjangkau = terjangkau || Date.now(); });
    }
    await tidur(200);
  }
  return 'batal';
}

// Angka yang dipakai: paket lewat, tenaga suara, lama suara, dan detik suara yang benar-benar datang.
export async function ukur(pc) {
  const u = { paket: 0, energi: 0, durasi: 0, nyata: 0 };
  (await pc.getStats()).forEach((s) => {
    if (s.kind !== 'audio') return;
    if (s.type === 'inbound-rtp') {
      u.paket = s.packetsReceived || 0;
      // Suara tambalan (concealed) dibuat browser saat paket tidak datang, jadi tidak dihitung sampai.
      u.nyata = Math.max(0, ((s.totalSamplesReceived || 0) - (s.concealedSamples || 0)) / 48_000);
    }
    if (s.type === 'outbound-rtp') u.paket = s.packetsSent || 0;
    if (s.type === 'inbound-rtp' || s.type === 'media-source') {
      u.energi = s.totalAudioEnergy || 0;
      u.durasi = s.totalSamplesDuration || 0;
    }
  });
  return u;
}

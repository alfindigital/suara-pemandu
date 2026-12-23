// Sambungan suara ke Cloudflare Realtime. Satu sambungan untuk satu suara, searah.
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

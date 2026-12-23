// Pemeriksaan SDP, yaitu teks perjanjian sambungan suara antara browser dan Cloudflare.
const MAKS = 20_000;

function urai(sdp) {
  if (typeof sdp !== 'string' || sdp.length > MAKS || !sdp.startsWith('v=0')) return null;
  const baris = sdp.split(/[\r\n]+/).filter(Boolean);
  const media = baris.filter((b) => b.startsWith('m='));
  if (media.length !== 1 || !/^m=audio [1-9]\d* [A-Z/]+( \d+)+$/.test(media[0])) return null;
  const opus = baris.map((b) => /^a=rtpmap:(\d+) opus\/48000(?:\/2)?$/i.exec(b)?.[1]).filter(Boolean);
  if (!opus.length) return null;
  return { baris, opus };
}

// Tawaran pemandu: satu jalur suara Opus saja. Video, jalur kedua, dan salinan ganda (red) memakai data berkali lipat.
export function periksaTawaran(sdp) {
  const isi = urai(sdp);
  const mid = isi?.baris.map((b) => /^a=mid:([\w-]{1,16})$/.exec(b)?.[1]).find(Boolean);
  if (!mid || !isi.baris.some((b) => b === 'a=sendonly' || b === 'a=sendrecv')) return null;
  const bersih = isi.baris
    .filter((b) => { const nomor = /^a=(?:rtpmap|fmtp|rtcp-fb):(\d+)/.exec(b)?.[1]; return !nomor || isi.opus.includes(nomor); })
    .map((b) => (b.startsWith('m=') ? b.split(' ').slice(0, 3).concat(isi.opus).join(' ') : b));
  return { sdp: `${bersih.join('\r\n')}\r\n`, mid };
}

export const jawabanBenar = (sdp) => urai(sdp) !== null;

const HEMAT = { maxaveragebitrate: '24000', stereo: '0', 'sprop-stereo': '0', usedtx: '0', useinbandfec: '1' };

// Browser pemandu mengikuti jawaban ini: 24 kbps, satu kanal, satu paket tiap 60 ms.
// usedtx=0 menjaga paket tetap mengalir saat pemandu diam. Cloudflare membuang jalur yang kosong 30 detik.
export function hemat(sdp) {
  const baris = sdp.split(/[\r\n]+/).filter(Boolean);
  const opus = baris.map((b) => /^a=rtpmap:(\d+) opus\/48000/i.exec(b)?.[1]).filter(Boolean);
  const hasil = [];
  for (const b of baris) {
    if (/^a=(?:max)?ptime:/.test(b) || opus.some((n) => b.startsWith(`a=fmtp:${n} `))) continue;
    hasil.push(b);
    const nomor = /^a=rtpmap:(\d+) opus\/48000/i.exec(b)?.[1];
    if (!nomor) continue;
    const lama = baris.find((x) => x.startsWith(`a=fmtp:${nomor} `))?.slice(`a=fmtp:${nomor} `.length) ?? '';
    const isi = new Map(lama.split(';').map((x) => x.trim().split('=')).filter(([k]) => k));
    for (const [k, v] of Object.entries(HEMAT)) isi.set(k, v);
    hasil.push(`a=fmtp:${nomor} ${[...isi].map(([k, v]) => (v === undefined ? k : `${k}=${v}`)).join(';')}`);
  }
  if (opus.length) hasil.push('a=ptime:60', 'a=maxptime:60');
  return `${hasil.join('\r\n')}\r\n`;
}

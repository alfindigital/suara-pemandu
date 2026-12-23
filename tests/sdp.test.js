import test from 'node:test';
import assert from 'node:assert/strict';
import { hemat, jawabanBenar, periksaTawaran } from '../server/sdp.js';
import { TAWARAN } from './bantu.js';

const ganti = (a, b) => { assert.ok(TAWARAN.includes(a), a); return TAWARAN.replace(a, b); };

test('tawaran wajar lewat, dan hanya Opus yang tersisa', () => {
  const { sdp, mid } = periksaTawaran(TAWARAN);
  assert.equal(mid, '0');
  assert.match(sdp, /^m=audio 9 UDP\/TLS\/RTP\/SAVPF 111\r$/m);
  assert.doesNotMatch(sdp, /red\/|PCMU|PCMA|G722|telephone|CN\/|a=fmtp:63/);
  for (const b of ['a=ice-ufrag:abcd', 'a=fingerprint:sha-256 00:11', 'a=sendonly', 'a=rtcp-fb:111 transport-cc', 'a=rtpmap:111 opus/48000/2']) assert.ok(sdp.includes(`${b}\r\n`), b);
});

test('video, jalur kedua, dan jalur kosong ditolak', () => {
  const video = 'm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=mid:1\r\na=rtpmap:96 VP8/90000\r\n';
  assert.equal(periksaTawaran(TAWARAN + video), null);
  assert.equal(periksaTawaran(TAWARAN + video.replace('video', 'audio').replace('VP8/90000', 'opus/48000/2')), null);
  assert.equal(periksaTawaran(TAWARAN + video.replace('\r\n', '\n')), null);
  assert.equal(periksaTawaran(ganti('a=sendonly', `a=x:1\r${video}a=sendonly`)), null, 'jalur kedua di balik CR tunggal');
  assert.equal(periksaTawaran(TAWARAN.replace('m=audio 9', 'm=video 9')), null);
  assert.equal(periksaTawaran(TAWARAN.replace('m=audio 9', 'm=audio 0')), null);
  assert.equal(periksaTawaran(`${TAWARAN}m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n`), null);
});

test('tanpa Opus, tanpa mid, hanya menerima, terlalu besar, atau bukan teks ditolak', () => {
  assert.equal(periksaTawaran(ganti('a=rtpmap:111 opus/48000/2', 'a=rtpmap:111 L16/48000/2')), null);
  assert.equal(periksaTawaran(ganti('a=mid:0\r\n', '')), null);
  assert.equal(periksaTawaran(ganti('a=mid:0', 'a=mid:0/../x')), null);
  assert.equal(periksaTawaran(ganti('a=sendonly', 'a=recvonly')), null);
  assert.equal(periksaTawaran(`${TAWARAN}a=x:${'y'.repeat(20_000)}`), null);
  for (const x of [undefined, null, 5, {}, [], '', 'halo']) assert.equal(periksaTawaran(x), null);
});

test('jawaban pendengar: satu jalur suara', () => {
  assert.equal(jawabanBenar(TAWARAN.replace('a=sendonly', 'a=recvonly')), true);
  assert.equal(jawabanBenar(`${TAWARAN}m=video 9 UDP/TLS/RTP/SAVPF 96\r\n`), false);
  assert.equal(jawabanBenar(undefined), false);
});

test('hemat memasang 24 kbps, paket 60 ms, dan tidak pernah berhenti mengirim', () => {
  const sdp = hemat(TAWARAN.replace('useinbandfec=1', 'useinbandfec=1;maxaveragebitrate=510000;usedtx=1;stereo=1') + 'a=ptime:20\r\n');
  const fmtp = /^a=fmtp:111 (.*)\r$/m.exec(sdp)[1].split(';');
  for (const x of ['minptime=10', 'maxaveragebitrate=24000', 'usedtx=0', 'stereo=0', 'useinbandfec=1']) assert.ok(fmtp.includes(x), x);
  assert.equal(new Set(fmtp.map((x) => x.split('=')[0])).size, fmtp.length);
  assert.equal(sdp.match(/a=fmtp:111 /g).length, 1);
  assert.deepEqual(sdp.match(/a=(?:max)?ptime:\d+/g), ['a=ptime:60', 'a=maxptime:60']);
  assert.ok(sdp.includes('a=fmtp:63 111/111'));
  assert.equal(hemat(sdp), sdp);
});

test('hemat tetap bekerja kalau jawaban tidak punya baris fmtp', () => {
  const sdp = hemat('v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\n');
  assert.match(sdp, /a=fmtp:111 maxaveragebitrate=24000;stereo=0;sprop-stereo=0;usedtx=0;useinbandfec=1\r\n/);
});

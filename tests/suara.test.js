// Pemutar suara pendengar, dijalankan dengan browser tiruan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buatPemutar, caraBawaan } from '../publik/js/suara.js';

const iphone = (os, sisa) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${sisa}`;
const ipad = (versi) => `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${versi} Safari/605.1.15`;

test('Web Audio hanya dipakai mulai iOS 17.6, karena versi sebelumnya menghentikannya saat layar terkunci', () => {
  for (const [ua, sentuh, cara] of [
    [iphone('15_8_3', 'Version/15.6.6 Mobile/15E148 Safari/604.1'), 5, 'elemen'],
    [iphone('16_7_10', 'Version/16.6 Mobile/15E148 Safari/604.1'), 5, 'elemen'],
    [iphone('17_5_1', 'Version/17.5 Mobile/15E148 Safari/604.1'), 5, 'elemen'],
    [iphone('17_5_1', 'Mobile/15E148 WhatsApp'), 5, 'elemen'],
    [iphone('17_6_1', 'Version/17.6 Mobile/15E148 Safari/604.1'), 5, 'alat'],
    [iphone('18_1', 'CriOS/131.0.0.0 Mobile/15E148 Safari/604.1'), 5, 'alat'],
    [iphone('18_7', 'Version/26.0 Mobile/15E148 Safari/604.1'), 5, 'alat'],
    [ipad('17.5'), 5, 'elemen'],
    [ipad('18.0'), 5, 'alat'],
    [ipad('18.0'), 0, 'elemen'], // Mac sungguhan
    ['Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36', 5, 'elemen'],
  ]) assert.equal(caraBawaan(ua, sentuh), cara, ua);
});

// <audio> tiruan. Mengganti sumber menjedanya tanpa kabar, seperti di browser.
const dibuat = [];
globalThis.Audio = class extends EventTarget {
  constructor() { super(); Object.assign(this, { paused: true, sumber: null }); dibuat.push(this); }
  get srcObject() { return this.sumber; }
  set srcObject(v) { this.sumber = v; this.paused = true; }
  setAttribute() {}
  removeAttribute() {}
  load() {}
  async play() { if (this.paused) { this.paused = false; this.dispatchEvent(new Event('play')); } }
  pause() { if (!this.paused) { this.paused = true; this.dispatchEvent(new Event('pause')); } }
};
const alatDibuat = [];
const simpul = () => ({ gain: {}, frequency: {}, connect() {}, disconnect() {}, start() {} });
globalThis.window = {
  AudioContext: class {
    constructor() { Object.assign(this, { state: 'running', currentTime: 0, destination: {}, dipasangi: 0, createGain: simpul, createOscillator: simpul }); alatDibuat.push(this); }
    createMediaStreamSource() { this.dipasangi += 1; return simpul(); }
    async resume() { this.state = 'running'; }
    async close() { this.state = 'closed'; }
  },
};
const tombol = {};
globalThis.MediaMetadata = class {};
Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: { setActionHandler: (nama, f) => { tombol[nama] = f; } } });

test('tombol jeda di layar kunci menghentikan suara, sedangkan telepon dan aplikasi lain tidak', () => {
  dibuat.length = 0;
  const p = buatPemutar('elemen', 'Bus 2');
  const [suara, nada] = dibuat;
  p.pasang({});
  assert.deepEqual([suara.paused, nada.paused, p.tertahan()], [false, false, false]);
  nada.pause(); // telepon atau aplikasi lain: Chrome hanya menjeda nadanya
  assert.equal(suara.paused, false, 'sesudah video di aplikasi lain, Chrome tidak memutar nadanya lagi, jadi suaranya tidak boleh ikut');
  nada.play();
  tombol.pause();
  assert.deepEqual([suara.paused, nada.paused, p.tertahan()], [true, true, true]);
  tombol.play();
  assert.deepEqual([suara.paused, nada.paused, p.tertahan()], [false, false, false]);
  p.tutup();
  assert.deepEqual([suara.paused, nada.paused], [true, true]);
});

test('nada lewat Web Audio tetap berbunyi selama nada <audio> dijeda, kecuali di iPhone', () => {
  // Chrome Android membekukan halaman yang diam semenit. Pemandu yang membisukan mikrofon cukup untuk itu.
  dibuat.length = 0;
  alatDibuat.length = 0;
  const p = buatPemutar('elemen', 'Bus 2');
  p.pasang({});
  assert.deepEqual(alatDibuat.map((x) => x.dipasangi), [0], 'suara pemandu lewat <audio> saja, kalau tidak terdengar dobel');
  dibuat[1].pause(); // aplikasi lain
  assert.equal(alatDibuat[0].state, 'running');
  tombol.pause(); // supaya tombol putar di layar kunci masih dijawab
  assert.equal(alatDibuat[0].state, 'running');
  alatDibuat[0].state = 'suspended';
  p.bangunkan();
  assert.equal(alatDibuat[0].state, 'running');
  p.tutup();
  assert.equal(alatDibuat[0].state, 'closed');

  alatDibuat.length = 0;
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1' });
  buatPemutar('elemen', 'Bus 2').tutup();
  delete navigator.userAgent;
  assert.equal(alatDibuat.length, 0, 'iOS lama menghentikan Web Audio saat layar terkunci');
});

test('detik yang dibunyikan berhenti selama dijeda, dan berlanjut melewati sambungan ulang', () => {
  let jam = 1_000;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => jam });
  dibuat.length = 0;
  const p = buatPemutar('elemen', 'Bus 2');
  p.pasang({});
  const awal = p.detik();
  const lewat = (detik) => { jam += detik * 1_000; return p.detik() - awal; };
  assert.equal(lewat(40), 40);
  dibuat[1].pause(); // aplikasi lain: suaranya jalan terus
  assert.equal(lewat(5), 45);
  tombol.pause();
  assert.equal(lewat(10), 45);
  tombol.play();
  assert.equal(lewat(5), 50);
  p.lepas();
  p.pasang({});
  assert.equal(lewat(5), 55);
  p.tutup();
  delete performance.now;

  const q = buatPemutar('alat', 'Bus 2');
  const alat = alatDibuat.at(-1);
  q.pasang({});
  assert.equal(alat.dipasangi, 1);
  alat.currentTime = 30; // berhenti sendiri selama iPhone menahannya
  assert.equal(q.detik(), 30);
  assert.equal(tombol.pause, null, 'jeda bawaan browser yang berlaku di cara ini');
  q.tutup();
});

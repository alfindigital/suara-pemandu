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

// <audio> tiruan. Sumber baru memulai hitungannya dari nol, seperti di browser.
const dibuat = [];
globalThis.Audio = class extends EventTarget {
  constructor() { super(); Object.assign(this, { paused: true, currentTime: 0, sumber: null }); dibuat.push(this); }
  get srcObject() { return this.sumber; }
  set srcObject(v) { this.sumber = v; this.currentTime = 0; }
  setAttribute() {}
  removeAttribute() {}
  load() {}
  async play() { if (this.paused) { this.paused = false; this.dispatchEvent(new Event('play')); } }
  pause() { if (!this.paused) { this.paused = true; this.dispatchEvent(new Event('pause')); } }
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
  assert.equal(suara.paused, false, 'halaman yang diam semenit dibekukan Chrome Android, lalu suaranya tidak kembali');
  nada.play();
  tombol.pause();
  assert.deepEqual([suara.paused, nada.paused, p.tertahan()], [true, true, true]);
  tombol.play();
  assert.deepEqual([suara.paused, nada.paused, p.tertahan()], [false, false, false]);
  p.tutup();
  assert.deepEqual([suara.paused, nada.paused], [true, true]);
});

test('detik yang dibunyikan berlanjut melewati sambungan ulang, di kedua cara putar', () => {
  dibuat.length = 0;
  const p = buatPemutar('elemen', 'Bus 2');
  p.pasang({});
  dibuat[0].currentTime = 40;
  assert.equal(p.detik(), 40);
  p.lepas();
  p.pasang({});
  dibuat[0].currentTime = 5;
  assert.equal(p.detik(), 45);
  p.tutup();

  const alat = { state: 'running', currentTime: 7, destination: {} };
  const simpul = () => ({ gain: {}, frequency: {}, connect() {}, disconnect() {}, start() {} });
  Object.assign(alat, { createGain: simpul, createOscillator: simpul, createMediaStreamSource: simpul, resume: async () => {}, close: async () => {} });
  globalThis.window = { AudioContext: function AudioContext() { return alat; } };
  const q = buatPemutar('alat', 'Bus 2');
  q.pasang({});
  alat.currentTime = 30;
  q.lepas();
  q.pasang({});
  alat.currentTime = 32;
  assert.equal(q.detik(), 32);
  assert.equal(tombol.pause, null, 'jeda bawaan browser yang berlaku di cara ini');
  q.tutup();
});

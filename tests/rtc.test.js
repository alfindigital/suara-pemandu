import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { tungguPulih } from '../publik/js/rtc.js';

const tenang = () => new Promise((r) => { setImmediate(r); });

// Sambungan tiruan: statusnya dan hitungan paketnya diatur tes.
const sambungan = (status, paket = 100) => ({ connectionState: status, paket, async getStats() { return new Map([['a', { kind: 'audio', type: 'inbound-rtp', packetsReceived: this.paket }]]); } });

const AWAL = Date.UTC(2027, 1, 8);
async function jalankan(pc, { jawaban = () => true, tunda = 0, kejadian = {}, batas = 60_000 } = {}) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: AWAL });
  const tanya = [];
  let batal = false;
  let hasil = null;
  const kerja = tungguPulih(pc, { paket: 100, tunda, batal: () => batal, tanya: async () => { const kini = Date.now() - AWAL; tanya.push(kini); return jawaban(kini); } }).then((x) => { hasil = [x, Date.now() - AWAL]; });
  for (let t = 0; t <= batas && !hasil; t += 200) {
    kejadian[t]?.(pc);
    await tenang();
    mock.timers.tick(200);
    await tenang();
  }
  if (!hasil) { batal = true; mock.timers.tick(200); }
  await kerja;
  mock.timers.reset();
  return { hasil: hasil[0], saat: hasil[1], tanya };
}

test('internet kembali sebelum sambungan menyerah: lanjut tanpa sambungan baru', async () => {
  const pulih = { 6000: (pc) => { pc.connectionState = 'connected'; pc.paket = 101; } };
  const h = await jalankan(sambungan('disconnected'), { jawaban: (kini) => kini > 6000, kejadian: pulih });
  assert.equal(h.hasil, 'hidup');
  assert.ok(h.saat <= 6600, String(h.saat));
});

test('server terjangkau tetapi suaranya tidak: diberi waktu satu detik, lalu sambungan baru', async () => {
  const h = await jalankan(sambungan('disconnected'));
  assert.equal(h.hasil, 'baru');
  assert.ok(h.saat >= 1000 && h.saat <= 1600, String(h.saat));
  assert.equal(h.tanya.length, 1);
});

test('sambungan yang sudah menyerah atau tidak ada: sambungan baru begitu server menjawab', async () => {
  for (const pc of [sambungan('failed'), sambungan('closed'), null]) {
    const h = await jalankan(pc);
    assert.equal(h.hasil, 'baru');
    assert.ok(h.saat <= 400, String(h.saat));
  }
});

test('tersambung tetapi tidak ada paket baru tidak dianggap hidup', async () => {
  const h = await jalankan(sambungan('connected', 100));
  assert.equal(h.hasil, 'baru');
});

test('tanpa internet: server ditanya makin jarang, tidak pernah membuat sambungan baru', async () => {
  const h = await jalankan(sambungan('failed'), { jawaban: () => false, batas: 300_000 });
  assert.equal(h.hasil, 'batal');
  const jarak = h.tanya.slice(1).map((t, i) => t - h.tanya[i]);
  assert.ok(jarak[0] >= 3000 && jarak[0] <= 3400, String(jarak[0]));
  assert.ok(jarak.at(-1) >= 10_000 && jarak.at(-1) <= 10_400, String(jarak.at(-1)));
});

test('pertanyaan yang menggantung disusul yang baru', async () => {
  const h = await jalankan(sambungan('failed'), { jawaban: (kini) => (kini < 3000 ? new Promise(() => {}) : true) });
  assert.equal(h.hasil, 'baru');
  assert.ok(h.saat <= 4000, String(h.saat));
});

test('pertanyaan pertama bisa ditunda, supaya kegagalan berulang tidak menyerbu server', async () => {
  const h = await jalankan(null, { tunda: 3000 });
  assert.ok(h.tanya[0] >= 3000 && h.tanya[0] <= 3400, String(h.tanya[0]));
});

// Pintu HTTP dan WebSocket di server/index.js, dengan lingkungan Cloudflare tiruan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { sidik } from '../server/umum.js';
import { SfuTiruan, TAWARAN, ambilCatatan } from './bantu.js';

registerHooks({
  resolve: (nama, konteks, lanjut) => (nama === 'cloudflare:workers'
    ? { url: 'data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }', shortCircuit: true }
    : lanjut(nama, konteks)),
});
globalThis.WebSocketRequestResponsePair = class {};
const { default: server, Ruang, Kuota } = await import('../server/index.js');

const KUNCI = 'kunci-pemandu-untuk-tes-server';

function siapkan(vars = {}) {
  const t = { biaya: 0, tulis: 0, alarm: null };
  const konteks = () => {
    const isi = new Map();
    return {
      storage: {
        get: async (n) => isi.get(n),
        put: async (n, x) => { t.tulis += 1; isi.set(n, structuredClone(x)); },
        setAlarm: async (kapan) => { t.alarm = kapan; },
        getAlarm: async () => t.alarm,
        deleteAlarm: async () => {},
        deleteAll: async () => { isi.clear(); },
      },
      blockConcurrencyWhile(kerja) { this.siap = kerja(); },
      setWebSocketAutoResponse() {},
      getWebSockets: () => [],
    };
  };
  // Seperti aslinya, panggilan pertama menunggu sampai objeknya selesai memuat isi penyimpanan.
  const objek = (Kelas) => {
    const semua = new Map();
    const hidupkan = () => {
      const ctx = konteks();
      return new Proxy(new Kelas(ctx, t.env), { get: (o, k) => (typeof o[k] === 'function' ? async (...a) => { await ctx.siap; return o[k](...a); } : o[k]) });
    };
    return { idFromName: (n) => n, get: (n) => semua.get(n) ?? semua.set(n, hidupkan()).get(n) };
  };
  t.env = {
    LAJU: { limit: async ({ delta }) => { t.biaya += delta; return { success: true }; } },
    REALTIME_APP_ID: 'app', REALTIME_APP_SECRET: 'rahasia', SANDI_PEMANDU: 'sandi yang benar', ...vars,
  };
  Object.assign(t.env, { RUANG: objek(Ruang), KUOTA: objek(Kuota) });
  t.minta = async (jalur, { isi, kunci, kepala } = {}) => {
    const awal = t.biaya;
    const r = await server.fetch(new Request(`https://contoh.id/api${jalur}`, { method: isi ? 'POST' : 'GET', headers: { ...kepala, ...(kunci && { Authorization: `Bearer ${kunci}` }) }, body: isi && JSON.stringify(isi) }), t.env);
    return { status: r.status, d: await r.json(), biaya: t.biaya - awal };
  };
  return t;
}

test('tebakan yang meleset kena denda lewat jalur mana pun', async () => {
  const t = siapkan();
  for (const [jalur, opsi] of [
    ['', {}],
    ['/ws', { kepala: { Upgrade: 'websocket' } }],
    ['/dengar', { isi: {} }],
    ['/siaran', { isi: { sdp: TAWARAN }, kunci: KUNCI }],
    ['/siap', { isi: { nomor: 'x' }, kunci: KUNCI }],
    ['/selesai', { isi: {}, kunci: KUNCI }],
  ]) {
    const r = await t.minta(`/ruang/48291307${jalur}`, opsi);
    assert.deepEqual([r.status, r.d.galat, r.biaya], [404, 'tidak-ada', 41], jalur);
  }
  assert.equal((await t.minta('/ruang', { isi: { nama: 'A', sandi: 'salah' } })).biaya, 60 + 40);

  // Dua jalur ini menjawab sama untuk ruang yang ada dan yang tidak, jadi tidak bisa dipakai menebak.
  const { d } = await t.minta('/ruang', { isi: { nama: 'A', sandi: 'sandi yang benar' } });
  for (const [jalur, isi] of [['/pergi', { slot: 'x' }], ['/jawab', { slot: 'x', sdp: TAWARAN }]]) {
    const [ada, tidak] = [await t.minta(`/ruang/${d.kode}${jalur}`, { isi }), await t.minta(`/ruang/48291307${jalur}`, { isi })];
    assert.deepEqual([ada.status, ada.d], [tidak.status, tidak.d], jalur);
  }
  assert.equal((await t.minta(`/ruang/${d.kode}`)).biaya, 1, 'yang benar tidak didenda');
});

test('membuat ruang: tertutup kalau belum disetel, perlu sandi, atau terbuka kalau memang diminta', async () => {
  const buat = async (vars, isi) => (await siapkan(vars).minta('/ruang', { isi: { nama: 'Bus 2', ...isi } })).d.galat;
  assert.equal(await buat({ SANDI_PEMANDU: undefined }), 'belum-dibuka');
  assert.equal(await buat({ SANDI_PEMANDU: 'umroh-2027!' }, { sandi: 'umroh-2027!' }), 'belum-dibuka', 'sandi 11 huruf terlalu mudah ditebak');
  const contoh = /^SANDI_PEMANDU=(.+)$/m.exec(readFileSync(new URL('../.dev.vars.example', import.meta.url), 'utf8'))[1].trim();
  assert.equal(await buat({ SANDI_PEMANDU: contoh }, { sandi: contoh }), 'belum-dibuka', 'contoh yang lupa diganti tertulis di repo publik, jadi tidak boleh berlaku');
  assert.equal(await buat({}), 'sandi');
  assert.equal(await buat({}, { sandi: 'sandi yang benar' }), undefined);
  assert.equal(await buat({ BUKA_UNTUK_UMUM: 'ya' }), undefined);
  assert.equal(await buat({ REALTIME_APP_SECRET: '' }), 'belum-dipasang');
});

const kabelTiruan = () => {
  const ws = { kirim: [], tutup: [], catatan: undefined };
  return Object.assign(ws, {
    send: (x) => ws.kirim.push(x),
    close: (kode) => ws.tutup.push(kode),
    serializeAttachment: (x) => { ws.catatan = x; },
    deserializeAttachment: () => ws.catatan,
  });
};

test('WebSocket: pengirim yang membanjiri diputus dan hampir tidak menulis apa pun', async () => {
  const t = siapkan();
  const ruang = t.env.RUANG.get('48291307');
  ruang.inti.sfu = new SfuTiruan();
  await ruang.buat({ nama: 'Bus 2', sidik: await sidik(KUNCI) });
  await ruang.siap(KUNCI, (await ruang.siarkan(KUNCI, 'tawaran', '0')).nomor);
  const kata = (ws, isi) => ruang.webSocketMessage(ws, typeof isi === 'string' ? isi : JSON.stringify(isi));

  const pemandu = kabelTiruan();
  await kata(pemandu, { kunci: KUNCI });
  assert.equal(JSON.parse(pemandu.kirim[0]).pendengar, 0);
  await kata(pemandu, { bisu: true });
  assert.deepEqual(pemandu.tutup, []);
  assert.equal((await ruang.keadaan()).siaran.bisu, true);

  const tulis = t.tulis;
  const awal = Date.now();
  for (let i = 0; i < 3000; i += 1) await kata(pemandu, { bisu: i % 2 === 0 });
  assert.equal(pemandu.tutup[0], 1013, 'kode ini berarti coba lagi nanti, bukan kunci salah');
  assert.ok(t.tulis - tulis <= 1 + (Date.now() - awal) / 300, String(t.tulis - tulis));

  for (const [siapa, isi] of [['kunci diulang', { kunci: KUNCI }], ['bukan JSON', 'halo'], ['terlalu panjang', `"${'x'.repeat(400)}"`]]) {
    pemandu.tutup.length = 0;
    await kata(pemandu, isi);
    assert.deepEqual(pemandu.tutup, [1008], siapa);
  }
  for (const isi of [{ bisu: false }, { kunci: 'salah' }, {}, null]) {
    const asing = kabelTiruan();
    await kata(asing, isi);
    assert.deepEqual([asing.tutup, asing.kirim], [[1008], []], JSON.stringify(isi));
  }
});

test('alarm yang gagal diulang paling cepat lima menit kemudian', async () => {
  const t = siapkan();
  const ruang = t.env.RUANG.get('48291307');
  ruang.inti.alarm = async () => { throw new Error('rusak'); };
  await ruang.alarm();
  assert.ok(t.alarm - Date.now() > 299_000, String(t.alarm));
  assert.deepEqual(ambilCatatan(), ['alarm: rusak']);
});

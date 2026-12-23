import test from 'node:test';
import assert from 'node:assert/strict';
import { bacaBatas } from '../server/batas.js';
import { IntiKuota } from '../server/kuota.js';
import { Sfu } from '../server/sfu.js';
import { acak, beberapa, kodeAcak, kunciIp, rapikanNama, samaSandi, samaSidik } from '../server/umum.js';
import { kodeDari, tulisKode } from '../publik/js/hitung.js';
import { simpananMap } from './bantu.js';

test('kode ruang selalu delapan angka, tidak berat sebelah di ujung, dan diterima halaman', () => {
  const urut = [4_294_967_295, 4_230_000_000, 4_229_999_999];
  assert.equal(kodeAcak(() => urut.shift()), '99999999');
  assert.equal(kodeAcak(() => 0), '10000000');
  for (let i = 0; i < 2000; i += 1) {
    const kode = kodeAcak();
    assert.match(kode, /^[1-9]\d{7}$/);
    assert.equal(kodeDari(tulisKode(kode)), kode);
  }
  assert.match(acak(24), /^[\w-]{32}$/);
});

test('nama dirapikan, karakter penyamar dibuang, panjang dibatasi', () => {
  assert.equal(rapikanNama('  Rombongan\n\t A  '), 'Rombongan A');
  assert.equal(rapikanNama('A\u202Egnaro\u200B'), 'A gnaro');
  assert.equal(rapikanNama('x'.repeat(80)).length, 60);
  assert.equal([...rapikanNama('\u{1F600}'.repeat(80))].length, 60);
  for (const x of ['', '   ', null, 7, {}, '\u200B']) assert.equal(rapikanNama(x), '');
});

test('alamat IPv6 dihitung per blok /64', () => {
  assert.equal(kunciIp('2001:db8:1:2:3:4:5:6'), kunciIp('2001:0db8:0001:0002::9'));
  assert.notEqual(kunciIp('2001:db8:1:2::1'), kunciIp('2001:db8:1:3::1'));
  assert.equal(kunciIp('::1'), '0:0:0:0');
  assert.equal(kunciIp('203.0.113.9'), '203.0.113.9');
  assert.equal(kunciIp(null), 'tanpa-alamat');
});

test('sandi dibandingkan lewat sidik', async () => {
  assert.equal(await samaSandi('rahasia', 'rahasia'), true);
  for (const x of ['Rahasia', '', undefined, null, 5, 'x'.repeat(201)]) assert.equal(await samaSandi(x, 'rahasia'), false);
  assert.equal(samaSidik('ab', 'abc'), false);
});

test('batas: isian kosong memakai bawaan, isian salah menghentikan server', () => {
  assert.deepEqual(bacaBatas({}), { pendengar: 100, menit: 240, jam: 40000, hari: 30, terbuka: false });
  assert.deepEqual(bacaBatas({ BATAS_PENDENGAR: '10', BATAS_MENIT: ' 90 ', BATAS_JAM_DENGAR: '220', UMUR_RUANG_HARI: '7', BUKA_UNTUK_UMUM: 'Ya' }), { pendengar: 10, menit: 90, jam: 220, hari: 7, terbuka: true });
  for (const x of ['0', '-1', '1.5', '1e9', 'banyak', '2000', 'Infinity', '0x10']) assert.throws(() => bacaBatas({ BATAS_PENDENGAR: x }), /BATAS_PENDENGAR/, x);
  for (const x of ['true', '1', 'yes', '']) assert.throws(() => bacaBatas({ BUKA_UNTUK_UMUM: x }), /BUKA_UNTUK_UMUM/, x);
});

test('kuota: memesan, mengembalikan, menolak yang lewat, dan melupakan tanggal lama', async () => {
  let kini = Date.UTC(2027, 0, 1, 23, 59);
  const simpanan = simpananMap();
  const k = new IntiKuota({ simpanan, batasDetik: 1000, jam: () => kini });
  await k.muat();
  const a = await k.pesan(600);
  assert.deepEqual(a, { ok: true, hari: '2027-01-01' });
  assert.deepEqual(await k.pesan(401), { ok: false });
  assert.equal((await k.pesan(400)).ok, true);
  for (const x of [0, -5, NaN, undefined]) assert.equal((await k.pesan(x)).ok, false);
  await k.kembali({ [a.hari]: 600, '2020-01-01': 99 });
  assert.equal(k.terpakai(), 400);
  await k.kembali({ [a.hari]: -50 });
  assert.equal(k.terpakai(), 450);
  // Dihitung untuk 31 tanggal: 1 Jan masih ikut pada 31 Jan, dan lepas pada 1 Feb.
  kini = Date.UTC(2027, 0, 31, 23, 59);
  assert.equal((await k.pesan(551)).ok, false);
  const lagi = new IntiKuota({ simpanan, batasDetik: 1000, jam: () => kini });
  await lagi.muat();
  assert.equal(lagi.terpakai(), 450);
  kini = Date.UTC(2027, 1, 1, 0, 0);
  assert.equal((await lagi.pesan(1000)).ok, true);
});

test('beberapa: semua dikerjakan, tidak lebih dari lebar yang diizinkan', async () => {
  let jalan = 0;
  let puncak = 0;
  const hasil = [];
  await beberapa([1, 2, 3, 4, 5, 6, 7], 3, async (x) => {
    jalan += 1; puncak = Math.max(puncak, jalan);
    await new Promise((r) => { setImmediate(r); });
    hasil.push(x); jalan -= 1;
  });
  assert.deepEqual(hasil.sort(), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(puncak, 3);
});

test('Sfu: alamat, kepala, dan arti setiap jawaban', async () => {
  const catat = [];
  let jawaban = [200, {}];
  const sfu = new Sfu({ app: 'APP', rahasia: 'R', ambil: async (alamat, opsi) => { catat.push([opsi.method, alamat, opsi.body && JSON.parse(opsi.body), opsi.headers]); return Response.json(jawaban[1], { status: jawaban[0] }); } });
  const DASAR = 'https://rtc.live.cloudflare.com/v1/apps/APP';

  jawaban = [201, { sessionId: 's1' }];
  assert.equal(await sfu.sesi(), 's1');
  assert.deepEqual(catat.at(-1), ['POST', `${DASAR}/sessions/new`, undefined, { Authorization: 'Bearer R' }]);
  jawaban = [401, { errorCode: 'unauthorized' }];
  await assert.rejects(sfu.sesi(), { kode: 'unauthorized' });

  jawaban = [200, { tracks: [{ mid: '0' }], sessionDescription: { type: 'answer', sdp: 'J' } }];
  assert.deepEqual(await sfu.terbitkan('s1', 'T', '0'), { sdp: 'J', mid: '0' });
  assert.deepEqual(catat.at(-1)[2], { sessionDescription: { type: 'offer', sdp: 'T' }, tracks: [{ location: 'local', mid: '0', trackName: 'suara' }] });
  await assert.rejects(sfu.langgan('s2', 's1'), /langgan: 200/);

  jawaban = [200, { requiresImmediateRenegotiation: true, tracks: [{ mid: '3' }], sessionDescription: { type: 'offer', sdp: 'O' } }];
  assert.deepEqual(await sfu.langgan('s2', 's1'), { sdp: 'O', mid: '3' });
  assert.deepEqual(catat.at(-1)[2], { tracks: [{ location: 'remote', sessionId: 's1', trackName: 'suara' }] });
  jawaban = [200, { tracks: [{ errorCode: 'empty_track_error' }] }];
  await assert.rejects(sfu.langgan('s2', 's1'), { kode: 'empty_track_error' });

  jawaban = [200, {}];
  await sfu.jawab('s2', 'J');
  assert.equal(catat.at(-1)[1], `${DASAR}/sessions/s2/renegotiate`);
  jawaban = [406, { errorCode: 'invalid_session_description' }];
  await assert.rejects(sfu.jawab('s2', 'J'), { kode: 'invalid_session_description' });

  for (const [status, isi, tertutup] of [
    [200, { tracks: [{ mid: '0' }] }, true],
    [200, { tracks: [{ mid: '0', errorCode: 'close_track_error' }] }, true],
    [200, { tracks: [{ mid: '0', errorCode: 'internal_error' }] }, false],
    [200, { errorCode: 'backend_error' }, false],
    [410, { errorCode: 'session_error' }, true],
    [425, { errorCode: 'session_error' }, false],
    [404, { errorCode: 'not_found' }, false],
    [503, {}, false],
  ]) { jawaban = [status, isi]; assert.equal(await sfu.tutup('s2', '0'), tertutup, `${status} ${JSON.stringify(isi)}`); }
  assert.deepEqual(catat.at(-1)[2], { tracks: [{ mid: '0' }], force: true });

  for (const [status, arti] of [[200, 'hidup'], [410, 'mati'], [425, 'belum'], [503, 'ragu'], [404, 'ragu']]) { jawaban = [status, {}]; assert.equal(await sfu.cek('s2'), arti); }
});

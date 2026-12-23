import { DurableObject } from 'cloudflare:workers';
import { bacaBatas } from './batas.js';
import { IntiKuota } from './kuota.js';
import { IntiRuang } from './ruang.js';
import { hemat, jawabanBenar, periksaTawaran } from './sdp.js';
import { Sfu } from './sfu.js';
import { acak, json, kodeAcak, kunciIp, rapikanNama, samaSandi, sidik } from './umum.js';

const STATUS = {
  isian: 400, nama: 400, sdp: 400, kunci: 403, sandi: 403, 'belum-dibuka': 403, 'tidak-ada': 404,
  'belum-siaran': 409, 'belum-suara': 409, berganti: 409, penuh: 409, kuota: 429, laju: 429,
  sfu: 502, 'belum-dipasang': 503, sibuk: 503,
};
const TEBAKAN = ['tidak-ada', 'kunci', 'sandi'];
const RUTE = /^\/api\/ruang\/(\d{8})(?:\/(ws|siaran|siap|selesai|dengar|jawab|pergi))?$/;

const kirim = (hasil) => json(hasil, hasil.galat ? STATUS[hasil.galat] || 500 : 200);
const dariNama = (ruang, nama) => ruang.get(ruang.idFromName(nama));

// Satu jatah per alamat internet: 600 per menit. Panggilan biasa 1, membuat ruang 60, salah tebak 40.
// Satu rombongan yang memakai Wi-Fi hotel yang sama tetap muat. Penebak hanya diperlambat: hitungan Cloudflare tidak
// persis, dan tebakan serentak pernah lolos sekitar 1.000 per menit. Karena itu kodenya 8 angka dan sandi pendek ditolak.
async function laju(env, request, biaya) {
  const { success } = await env.LAJU.limit({ key: kunciIp(request.headers.get('CF-Connecting-IP')), delta: biaya });
  return success;
}

async function bacaIsi(request) {
  const potongan = [];
  let panjang = 0;
  for await (const x of request.body ?? []) {
    panjang += x.length;
    if (panjang > 30_000) return null;
    potongan.push(x);
  }
  try {
    const isi = JSON.parse(await new Blob(potongan).text());
    return isi && typeof isi === 'object' && !Array.isArray(isi) ? isi : null;
  } catch {
    return null;
  }
}

async function buatRuang(env, batas, isi) {
  const nama = rapikanNama(isi.nama);
  if (!nama) return { galat: 'nama' };
  if (!batas.terbuka) {
    if (String(env.SANDI_PEMANDU ?? '').length < 12) return { galat: 'belum-dibuka' };
    if (!(await samaSandi(isi.sandi, env.SANDI_PEMANDU))) return { galat: 'sandi' };
  }
  const kunci = acak(24);
  const sidikKunci = await sidik(kunci);
  for (let i = 0; i < 6; i += 1) {
    const kode = kodeAcak();
    const hasil = await dariNama(env.RUANG, kode).buat({ nama, sidik: sidikKunci });
    if (!hasil.galat) return { kode, kunci, habis: hasil.habis };
  }
  return { galat: 'sibuk' };
}

function kerjakan(ruang, aksi, isi, kunci) {
  if (aksi === 'siaran') {
    const tawaran = periksaTawaran(isi.sdp);
    return tawaran ? ruang.siarkan(kunci, tawaran.sdp, tawaran.mid) : { galat: 'sdp' };
  }
  if (aksi === 'siap') return ruang.siap(kunci, isi.nomor, isi.bisu === true);
  if (aksi === 'selesai') return ruang.akhiri(kunci);
  if (aksi === 'dengar') return ruang.dengar(isi.slot);
  if (aksi === 'jawab') return jawabanBenar(isi.sdp) ? ruang.jawab(isi.slot, isi.sdp) : { galat: 'sdp' };
  return ruang.pergi(isi.slot);
}

async function api(request, env, jalur) {
  let batas;
  try {
    batas = bacaBatas(env);
  } catch (e) {
    return json({ galat: 'pengaturan', pesan: e.message }, 500);
  }
  if (!(await laju(env, request, 1))) return kirim({ galat: 'laju' });
  const siap = !!(env.REALTIME_APP_ID && env.REALTIME_APP_SECRET);
  const { method } = request;

  if (jalur === '/api/batas' && method === 'GET') {
    const terpakai = await dariNama(env.KUOTA, 'semua').isi();
    return json({ siap, terbuka: batas.terbuka, pendengar: batas.pendengar, menit: batas.menit, jam: batas.jam, hari: batas.hari, terpakai });
  }
  if (!siap) return kirim({ galat: 'belum-dipasang' });

  let hasil;
  const [, kode, aksi] = RUTE.exec(jalur) || [];
  if (jalur === '/api/ruang' && method === 'POST') {
    if (!(await laju(env, request, 59))) return kirim({ galat: 'laju' });
    const isi = await bacaIsi(request);
    hasil = isi ? await buatRuang(env, batas, isi) : { galat: 'isian' };
  } else if (kode && method === 'GET' && !aksi) {
    hasil = await dariNama(env.RUANG, kode).keadaan();
  } else if (kode && method === 'GET' && aksi === 'ws') {
    if (request.headers.get('Upgrade') !== 'websocket') return kirim({ galat: 'isian' });
    const jawab = await dariNama(env.RUANG, kode).fetch(request);
    if (jawab.status === 404) await laju(env, request, 40);
    return jawab;
  } else if (kode && method === 'POST' && aksi && aksi !== 'ws') {
    const isi = await bacaIsi(request);
    const kunci = /^Bearer ([\w-]{10,100})$/.exec(request.headers.get('Authorization') || '')?.[1];
    hasil = isi ? await kerjakan(dariNama(env.RUANG, kode), aksi, isi, kunci) : { galat: 'isian' };
    if (aksi === 'siaran' && hasil.sdp) hasil.sdp = hemat(hasil.sdp);
  } else {
    return json({ galat: 'tidak-dikenal' }, 404);
  }
  if (TEBAKAN.includes(hasil.galat)) await laju(env, request, 40);
  return kirim(hasil);
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return env.ASET.fetch(request);
    try {
      return await api(request, env, pathname);
    } catch (e) {
      console.error(`api: ${e.message}`);
      return json({ galat: 'server' }, 500);
    }
  },
};

const simpananDo = (ctx, nama) => ({
  ambil: () => ctx.storage.get(nama),
  simpan: (isi) => ctx.storage.put(nama, isi),
  hapus: async () => { await ctx.storage.deleteAlarm(); await ctx.storage.deleteAll(); },
  alarm: (kapan) => ctx.storage.setAlarm(kapan),
  adaAlarm: async () => (await ctx.storage.getAlarm()) !== null,
});

export class Kuota extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.inti = new IntiKuota({ simpanan: simpananDo(ctx, 'pakai'), batasDetik: bacaBatas(env).jam * 3600 });
    ctx.blockConcurrencyWhile(() => this.inti.muat());
  }

  pesan(detik) { return this.inti.pesan(detik); }
  kembali(perHari) { return this.inti.kembali(perHari); }
  isi() { return this.inti.terpakai(); }
}

export class Ruang extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const kuota = () => dariNama(env.KUOTA, 'semua');
    this.batas = bacaBatas(env);
    this.inti = new IntiRuang({
      simpanan: simpananDo(ctx, 'ruang'),
      sfu: new Sfu({ app: env.REALTIME_APP_ID, rahasia: env.REALTIME_APP_SECRET, dasar: env.SFU_DASAR }),
      kuota: { pesan: async (detik) => kuota().pesan(detik), kembali: async (perHari) => kuota().kembali(perHari) },
      batas: this.batas,
      kabari: (siapa) => this.#kabari(siapa),
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(() => this.inti.muat());
  }

  buat(isi) { return this.inti.buat(isi); }
  keadaan() { return this.inti.keadaan(); }
  siarkan(kunci, sdp, mid) { return this.inti.siarkan(kunci, sdp, mid); }
  siap(kunci, nomor, bisu) { return this.inti.siap(kunci, nomor, bisu); }
  akhiri(kunci) { return this.inti.akhiri(kunci); }
  dengar(slot) { return this.inti.dengar(slot); }
  jawab(slot, sdp) { return this.inti.jawab(slot, sdp); }
  pergi(slot) { return this.inti.pergi(slot); }

  async alarm() {
    try {
      await this.inti.alarm();
    } catch (e) {
      console.error(`alarm: ${e.message}`);
      await this.ctx.storage.setAlarm(Date.now() + 300_000);
    }
  }

  // Kabar ruang lewat WebSocket yang boleh tidur, supaya ruang yang diam tidak memakai jatah harian.
  async fetch() {
    const kabar = this.inti.keadaan();
    if (kabar.galat) return kirim(kabar);
    if (this.ctx.getWebSockets().length >= this.batas.pendengar * 2 + 20) return kirim({ galat: 'sibuk' });
    const [klien, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify(kabar));
    return new Response(null, { status: 101, webSocket: klien });
  }

  async webSocketMessage(ws, pesan) {
    let isi = null;
    try {
      if (typeof pesan === 'string' && pesan.length < 300) isi = JSON.parse(pesan);
    } catch {
      // Ditangani di bawah: pesan yang tidak dikenal menutup sambungan.
    }
    const pemandu = !!ws.deserializeAttachment()?.pemandu;
    if (!pemandu && typeof isi?.kunci === 'string' && (await this.inti.cocok(isi.kunci))) {
      ws.serializeAttachment({ pemandu: true });
      ws.send(JSON.stringify(this.inti.keadaan(true)));
    } else if (pemandu && typeof isi?.bisu === 'boolean') {
      if (!(await this.inti.bisu(isi.bisu))) ws.close(1013, 'terlalu cepat');
    } else {
      ws.close(1008, 'pesan tidak dikenal');
    }
  }

  #kabari(siapa) {
    for (const ws of this.ctx.getWebSockets()) {
      const pemandu = !!ws.deserializeAttachment()?.pemandu;
      if (siapa === 'pemandu' && !pemandu) continue;
      try {
        if (siapa === 'hapus') ws.close(4404, 'ruang habis');
        else ws.send(JSON.stringify(this.inti.keadaan(pemandu)));
      } catch {
        // Sambungan ini baru saja putus. Browsernya menyambung ulang sendiri.
      }
    }
  }
}

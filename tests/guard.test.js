// Aturan keras proyek, diperiksa otomatis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const akar = new URL('../', import.meta.url);
const baca = (p) => readFileSync(new URL(p, akar), 'utf8');
const isiFolder = (f) => readdirSync(new URL(`${f}/`, akar)).map((x) => `${f}/${x}`);
const js = isiFolder('publik/js');
const server = isiFolder('server');
const HALAMAN = { 'publik/index.html': 'beranda', 'publik/pandu/index.html': 'pandu', 'publik/d/index.html': 'dengar' };
const html = [...Object.keys(HALAMAN), 'publik/404.html'];
const semua = [...js, ...server, ...html, ...isiFolder('tests'), ...isiFolder('tools'), 'publik/css/gaya.css', 'publik/_headers', 'README.md', 'LICENSE', 'package.json', 'wrangler.jsonc', 'wrangler.demo.jsonc', '.dev.vars.example'];
const SUMBER = 'https://github.com/alfindigital/suara-pemandu';

test('teks pengguna tidak pernah menjadi HTML atau gaya', () => {
  for (const f of js) assert.doesNotMatch(baca(f), /innerHTML|outerHTML|insertAdjacentHTML|DOMParser|document\.write|\beval\(|new Function|\.style\b|setAttribute\(['"](?:style|on)|srcdoc|createContextualFragment/, f);
  for (const f of html) assert.doesNotMatch(baca(f), /<script(?![^>]*src=)|\son\w+=|\sstyle=|<style/, f);
});

test('kebijakan keamanan halaman ketat dan persis', () => {
  const mau = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'";
  assert.match(baca('publik/_headers'), /^\/\*\n/);
  assert.ok(baca('publik/_headers').includes(`Content-Security-Policy: ${mau}\n`));
  for (const x of ['X-Content-Type-Options: nosniff', 'Strict-Transport-Security: max-age=31536000', 'Referrer-Policy: no-referrer', 'Permissions-Policy: microphone=(self), camera=(), geolocation=()']) assert.ok(baca('publik/_headers').includes(x), x);
});

test('tidak ada alamat luar selain yang perlu', () => {
  const boleh = { 'publik/index.html': [SUMBER, SUMBER], 'server/sfu.js': ['https://rtc.live.cloudflare.com/v1'] };
  for (const f of [...js, ...server, ...html, 'publik/css/gaya.css']) {
    const ada = (baca(f).match(/(?:https?|wss?):\/\/[^\s'"`)<$\\]+/g) || []);
    assert.deepEqual(ada, boleh[f] || [], f);
    assert.doesNotMatch(baca(f), /@import|url\(/, f);
  }
  assert.deepEqual(js.filter((f) => /stuns?:|turns?:/.test(baca(f))), ['publik/js/rtc.js']);
  assert.equal(baca('publik/js/rtc.js').match(/stun:[\w.:]+/g).join(), 'stun:stun.cloudflare.com:3478');
});

test('kunci pemandu hanya disentuh tempat yang perlu', () => {
  assert.deepEqual(js.filter((f) => /\bkunci\b/.test(baca(f).replace(/\/\/.*$/gm, ''))).map((f) => f.slice(10)).sort(), ['beranda.js', 'hitung.js', 'kabel.js', 'pandu.js', 'umum.js']);
  const pandu = baca('publik/js/pandu.js');
  assert.equal(pandu.match(/linkPindah\(/g).length, 1, 'link berisi kunci hanya dibuat di satu tempat');
  assert.match(pandu, /const link = linkDengar\(location\.origin, kode\);/);
  assert.match(pandu, /history\.replaceState\(null, '', `#\$\{kode\}`\)/);
  for (const f of server) assert.doesNotMatch(baca(f), /console\.\w+\([^)]*(?:kunci|sandi|SECRET|rahasia)/i, f);
});

test('tidak ada em dash atau emoji', () => {
  for (const f of semua) assert.doesNotMatch(baca(f), /\u2014|\p{Extended_Pictographic}/u, f);
});

test('layar terkunci tidak pernah dijanjikan', () => {
  for (const f of [...js, ...html, 'README.md']) assert.doesNotMatch(baca(f), /boleh dikunci|pasti (?:bunyi|jalan|tetap)|dijamin|tanpa batas|100%/i, f);
});

test('tidak ada dependensi, dan rahasia tidak ikut di pengaturan', () => {
  const pkg = JSON.parse(baca('package.json'));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
  for (const f of ['wrangler.jsonc', 'wrangler.demo.jsonc']) assert.doesNotMatch(baca(f), /REALTIME_APP|SANDI_PEMANDU|account_id/, f);
  assert.match(baca('.gitignore'), /^\.dev\.vars$/m);
  for (const baris of baca('.dev.vars.example').trim().split('\n')) assert.match(baris, /^[A-Z_]+=isi-[a-z-]+$/);
});

test('wrangler selalu dipanggil versi terbarunya', () => {
  // Versi lama yang sudah terpasang di komputer menolak compatibility_date yang lebih baru, lalu server lokal tidak menyala.
  for (const f of ['package.json', 'README.md']) {
    assert.match(baca(f), /npx wrangler@latest/, f);
    assert.doesNotMatch(baca(f), /npx wrangler(?!@latest)/, f);
  }
});

test('pemasang baru dan demo mulai tertutup, dan jatah demo kecil', () => {
  const vars = (f) => JSON.parse(baca(f).replace(/^\s*\/\/.*$/gm, '')).vars;
  // Cloudflare menagih data yang keluar dan belum punya batas biaya untuk Realtime. Jatah di sini menghitung jam saja.
  // Jadi yang menjaga tagihan adalah sandi: hanya orang yang dipercaya yang bisa mengirim suara.
  for (const f of ['wrangler.jsonc', 'wrangler.demo.jsonc']) assert.equal(vars(f).BUKA_UNTUK_UMUM, 'tidak', f);
  const demo = vars('wrangler.demo.jsonc');
  assert.ok(Number(demo.BATAS_PENDENGAR) <= 10 && Number(demo.BATAS_MENIT) <= 90 && Number(demo.BATAS_JAM_DENGAR) <= 220);
});

const impor = (isi) => [...isi.matchAll(/^import\s*\{([^}]*)\}\s*from\s*'(\.\.?\/[^']+)';/gm)].map((m) => [m[1].split(',').map((x) => x.trim()).filter(Boolean), m[2]]);
const ekspor = (isi) => new Set([...isi.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+([\w$]+)/gm)].map((m) => m[1]));

test('setiap nama yang diimpor memang ada dan dipakai, dan setiap ekspor ada pemakainya', () => {
  const dipakai = new Set();
  for (const f of [...js, ...server, ...isiFolder('tests')]) {
    const isi = baca(f);
    const badan = isi.replace(/^import .*$/gm, '');
    for (const [nama, dari] of impor(isi)) {
      const asal = new URL(dari, new URL(f, akar));
      assert.ok(existsSync(asal), `${f}: ${dari}`);
      for (const n of nama) {
        assert.ok(ekspor(readFileSync(asal, 'utf8')).has(n), `${f} mengimpor ${n} dari ${dari}`);
        assert.match(badan, new RegExp(`(?<![\\w$])${n.replace('$', '\\$')}(?![\\w$])`), `${f} tidak memakai ${n}`);
        if (!f.startsWith('tests/')) dipakai.add(n);
      }
    }
  }
  for (const f of js) for (const n of ekspor(baca(f))) assert.ok(dipakai.has(n) || baca(f).split(new RegExp(`\\b${n}\\b`)).length > 2, `${f}: ekspor ${n} tidak dipakai`);
});

test('setiap id yang dipakai skrip ada di halamannya, dan tidak ada id ganda', () => {
  for (const [f, nama] of Object.entries(HALAMAN)) {
    const isi = baca(f);
    const id = [...isi.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(id).size, id.length, `${f}: id ganda`);
    const skrip = baca(`publik/js/${nama}.js`);
    for (const [, n] of skrip.matchAll(/(?:\$\(|salin\([^;]*, )'(\w+)'\)/g)) assert.ok(id.includes(n), `${nama}.js memakai #${n}`);
    for (const [, n] of isi.matchAll(/\sfor="([^"]+)"/g)) assert.ok(id.includes(n), `${f}: label ${n}`);
    for (const [tombol] of isi.matchAll(/<button[^>]*>/g)) {
      const n = /\sid="([^"]+)"/.exec(tombol)?.[1];
      if (n && n !== 'tema') assert.ok(skrip.includes(`$('${n}')`), `${f}: tombol ${n} tidak punya kerja`);
      assert.match(tombol, /type="(?:button|submit)"/, tombol);
    }
  }
});

test('setiap berkas yang disebut halaman memang ada', () => {
  for (const f of html) {
    for (const [, alamat] of baca(f).matchAll(/(?:src|href)="(\/[^"]*)"/g)) {
      const tujuan = alamat.endsWith('/') ? `${alamat}index.html` : alamat;
      assert.ok(existsSync(new URL(`publik${tujuan}`, akar)), `${f}: ${alamat}`);
    }
    assert.ok(baca(f).includes('<html lang="id">'), f);
    assert.ok(baca(f).includes('<script src="/js/tema.js"></script>'), f);
  }
});

test('halaman yang dibuka lewat http pindah ke https sebelum apa pun dijalankan', () => {
  assert.match(baca('publik/js/tema.js').replace(/^\/\/.*\n/gm, ''), /^if \(!isSecureContext && location\.protocol === 'http:'\) location\.protocol = 'https:';\n/);
});

test('tombol yang terlihat sejak awal tidak bisa ditekan sebelum skripnya siap', () => {
  for (const f of html) {
    for (const [tombol] of baca(f).replace(/<form[^>]*hidden>[\s\S]*?<\/form>/g, '').matchAll(/<button[^>]*type="submit"[^>]*>/g)) assert.match(tombol, /\sdisabled/, `${f}: ${tombol}`);
  }
  assert.equal(baca('publik/js/beranda.js').match(/\$\('tombol\w+'\)\.disabled = false;\n/g).length, 3);
});

test('setiap halaman mengunduh semua modulnya serentak', () => {
  for (const [f, nama] of Object.entries(HALAMAN)) {
    const perlu = new Set();
    const telusur = (n) => { for (const [, dari] of impor(baca(`publik/js/${n}.js`))) if (!perlu.has(dari.slice(2, -3))) { perlu.add(dari.slice(2, -3)); telusur(dari.slice(2, -3)); } };
    telusur(nama);
    const diunduh = [...baca(f).matchAll(/rel="modulepreload" href="\/js\/(\w+)\.js"/g)].map((m) => m[1]);
    assert.deepEqual(diunduh.sort(), [...perlu].sort(), f);
  }
});

test('payung di halaman pemandu dan pendengar sama persis', () => {
  const bidang = (f) => [...baca(f).matchAll(/<path d="(M[^"]+)"\/>/g)].map((m) => m[1]);
  assert.equal(bidang('publik/pandu/index.html').length, 8);
  assert.deepEqual(bidang('publik/pandu/index.html'), bidang('publik/d/index.html'));
});

test('hitungan dan QR tidak menyentuh halaman', () => {
  for (const f of ['hitung', 'qr']) assert.doesNotMatch(baca(`publik/js/${f}.js`), /\bdocument\b|\bwindow\b|localStorage|sessionStorage|^import /m, f);
});

test('nada bantu cukup panjang untuk sesi media Chrome', () => {
  // Diukur di Chrome: bunyi 4 detik hanya dapat sesi sementara, 6 detik dapat sesi penuh.
  const detik = Number(/function nadaSunyi\(detik = (\d+)\)/.exec(baca('publik/js/suara.js'))[1]);
  assert.ok(detik >= 6, `${detik} detik`);
});

test('layar pemandu diminta menyala di setiap ketukan', () => {
  // Safari menolaknya kalau ketukan terakhir sudah lewat 5 detik, sedangkan izin mikrofon bisa dijawab lebih lama.
  // iOS 16 juga menolaknya saat pemandu kembali dari aplikasi lain, sampai layarnya diketuk lagi.
  assert.match(baca('publik/js/pandu.js'), /\ndocument\.addEventListener\('click', jagaLayar\);\n/);
});

test('laporan layar pendengar dihitung sebelum pemutarnya dibangunkan', () => {
  // Suara yang datang tetap dihitung browser walau pemutarnya ditahan. Hitungan pemutar sendiri melompati waktu tertahan begitu ia dibangunkan.
  const f = baca('publik/js/dengar.js');
  assert.match(f, /\n  if \(mati\) laporkanLayar\(\);\n  if \(pemutar\) pemutar\.bangunkan\(\);\n/);
  assert.match(f, /Math\.min\(suara\.total\(\) - awal, dibunyikan\)/);
});

test('sasaran ketuk minimal 48px', () => {
  const css = baca('publik/css/gaya.css');
  for (const k of ['button\\.utama, a\\.utama', 'button\\.biasa', 'input', 'summary', '\\.merek', '\\.tema', 'footer a', '\\.ruangku a']) {
    const m = new RegExp(`(?:^|\\n)${k} \\{[^}]*min-height: (\\d+)px`).exec(css);
    assert.ok(m && Number(m[1]) >= 48, k);
  }
});

test('warna cukup kontras di tema terang dan gelap', () => {
  const css = baca('publik/css/gaya.css');
  const tema = (awal) => Object.fromEntries([...css.slice(css.indexOf(awal)).split('}')[0].matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
  const terang = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
  const rasio = (a, b) => (Math.max(terang(a), terang(b)) + 0.05) / (Math.min(terang(a), terang(b)) + 0.05);
  const gelap = tema(':root[data-tema="gelap"]');
  assert.deepEqual(tema(':root:not([data-tema="terang"])'), gelap, 'dua blok gelap harus sama');
  for (const t of [tema(':root {'), gelap]) {
    for (const [a, b, min] of [['ink', 'bg', 7], ['ink', 'surface', 7], ['muted', 'bg', 4.5], ['muted', 'surface', 4.5], ['on-payung', 'payung', 4.5], ['payung', 'bg', 4.5], ['payung', 'surface', 4.5], ['line', 'bg', 3], ['line', 'surface', 3], ['payung', 'panel', 3]]) {
      assert.ok(rasio(t[a], t[b]) >= min, `${a} di ${b}: ${rasio(t[a], t[b]).toFixed(2)}`);
    }
  }
});

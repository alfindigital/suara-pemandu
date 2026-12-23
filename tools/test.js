// Menjalankan semua tes di dua zona waktu sekaligus: Jakarta, dan satu yang di belakang UTC.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const files = readdirSync(new URL('../tests', import.meta.url)).filter((f) => f.endsWith('.test.js')).map((f) => 'tests/' + f);
const jalan = (TZ) => new Promise((ok) => {
  const p = spawn(process.execPath, ['--test', ...files], { cwd: root, env: { ...process.env, TZ } });
  let isi = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { isi += d; });
  p.on('close', (kode) => { console.log(`\n=== Zona waktu ${TZ} ===\n${isi}`); ok(kode); });
});
const hasil = await Promise.all(['Asia/Jakarta', 'America/New_York'].map(jalan));
process.exit(hasil.every((k) => k === 0) ? 0 : 1);

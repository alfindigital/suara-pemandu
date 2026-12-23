// Batas dibaca dari variabel Worker. Isian yang salah menghentikan server, supaya batas tidak hilang diam-diam.
export function bacaBatas(env) {
  const angka = (nama, bawaan, maks) => {
    const teks = String(env[nama] ?? '').trim();
    if (!teks) return bawaan;
    const n = /^\d+$/.test(teks) ? Number(teks) : NaN;
    if (!(n >= 1 && n <= maks)) throw new Error(`${nama} harus bilangan bulat 1 sampai ${maks}`);
    return n;
  };
  const buka = String(env.BUKA_UNTUK_UMUM ?? 'tidak').trim().toLowerCase();
  if (buka !== 'ya' && buka !== 'tidak') throw new Error('BUKA_UNTUK_UMUM harus "ya" atau "tidak"');
  return {
    pendengar: angka('BATAS_PENDENGAR', 100, 1000),
    menit: angka('BATAS_MENIT', 240, 1440),
    jam: angka('BATAS_JAM_DENGAR', 40_000, 1_000_000),
    hari: angka('UMUR_RUANG_HARI', 30, 365),
    terbuka: buka === 'ya',
  };
}

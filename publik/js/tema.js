// Mikrofon hanya jalan lewat https, sedangkan domain milik pemasang belum tentu mengalihkan http.
if (!isSecureContext && location.protocol === 'http:') location.protocol = 'https:';

// Dimuat di <head> tanpa menunggu, supaya halaman tidak berkedip dari terang ke gelap.
(() => {
  const akar = document.documentElement;
  const sistem = matchMedia('(prefers-color-scheme: dark)');
  let pilihan = '';
  try {
    pilihan = localStorage.getItem('tema') || '';
  } catch {
    // Penyimpanan ditolak browser: ikut tema HP saja.
  }
  if (pilihan === 'gelap' || pilihan === 'terang') akar.dataset.tema = pilihan;
  const gelap = () => (akar.dataset.tema ? akar.dataset.tema === 'gelap' : sistem.matches);

  document.addEventListener('DOMContentLoaded', () => {
    const tombol = document.getElementById('tema');
    const label = () => { tombol.textContent = gelap() ? 'Tema terang' : 'Tema gelap'; };
    tombol.hidden = false;
    label();
    if (sistem.addEventListener) sistem.addEventListener('change', label);
    tombol.addEventListener('click', () => {
      akar.dataset.tema = gelap() ? 'terang' : 'gelap';
      try {
        localStorage.setItem('tema', akar.dataset.tema);
      } catch {
        // Pilihan berlaku sampai halaman ditutup.
      }
      label();
    });
  });
})();

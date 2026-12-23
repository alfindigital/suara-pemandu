// Kabar keadaan ruang. Lewat WebSocket kalau bisa. Kalau tidak bisa, keadaan ditanya lewat HTTP
// setiap kali mencoba menyambung lagi, jadi halaman tetap benar di jaringan yang menahan WebSocket.
import { api } from './umum.js';
import { jedaKabar } from './hitung.js';

const DETAK = 25_000;
const TUNGGU_JAWAB = 8_000;

export function sambungKabar(kode, { kunci, saat }) {
  let ws = null;
  let gagal = 0;
  let nanti = 0;
  let jaga = 0;
  let ditanya = false; // sudah mengirim ping dan menunggu pong
  let diakui = false; // server sudah menerima kunci pemandu di sambungan ini
  let hidup = 0; // jam terakhir ada kabar apa pun dari server
  let tamat = false;

  const lapor = (d) => {
    if (tamat) return;
    if (d.galat === 'tidak-ada' || d.galat === 'kunci') tutup();
    saat(d);
  };
  const tanya = async () => {
    const d = await api(`/ruang/${kode}`);
    lapor(d);
    return !d.galat;
  };

  function buang() {
    clearTimeout(jaga);
    const lama = ws;
    ws = null;
    if (lama) lama.close();
  }

  function ulang() {
    buang();
    if (tamat) return;
    gagal += 1;
    clearTimeout(nanti);
    nanti = setTimeout(async () => {
      // Dijawab berarti hanya WebSocket yang ditahan, dan pertanyaan ini satu-satunya kabar. Jedanya tetap 15 detik.
      if (await tanya()) gagal = Math.min(gagal, 5);
      buka();
    }, jedaKabar(gagal));
  }

  // Menunggu tanda hidup. Sambungan yang diam dianggap mati, karena HP sering tidak memberi tahu.
  const tungguJawab = (ms) => { ditanya = true; clearTimeout(jaga); jaga = setTimeout(ulang, ms); };
  const tandaHidup = () => { ditanya = false; hidup = Date.now(); clearTimeout(jaga); jaga = setTimeout(periksa, DETAK); };
  function periksa(ms = TUNGGU_JAWAB) {
    if (ws?.readyState !== 1 || ditanya) return;
    ws.send('ping');
    tungguJawab(ms);
  }

  function buka() {
    clearTimeout(nanti);
    if (tamat || ws) return;
    let baru;
    try {
      baru = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/ruang/${kode}/ws`);
    } catch {
      ulang();
      return;
    }
    ws = baru;
    diakui = false;
    tungguJawab(12_000);
    baru.onopen = () => { if (ws === baru && kunci) baru.send(JSON.stringify({ kunci })); };
    baru.onmessage = (e) => {
      if (ws !== baru) return;
      gagal = 0;
      tandaHidup();
      if (e.data === 'pong') return;
      const d = JSON.parse(e.data);
      if ('pendengar' in d) diakui = true; // hanya kabar untuk pemandu yang memuat jumlah pendengar
      lapor(d);
    };
    baru.onclose = (e) => {
      if (ws !== baru) return;
      if (e.code === 4404) lapor({ galat: 'tidak-ada' });
      else if (e.code === 1008 && kunci && !diakui) lapor({ galat: 'kunci' });
      else ulang();
    };
  }

  // Dipanggil saat layar menyala lagi atau internet kembali.
  function segarkan() {
    if (tamat) return;
    gagal = 0;
    if (ws?.readyState === 1) {
      ditanya = false;
      periksa(3_000);
    } else {
      buang();
      buka();
    }
    tanya();
  }

  function tutup() {
    tamat = true;
    clearTimeout(nanti);
    buang();
  }

  const saatTampak = () => { if (!document.hidden) segarkan(); };
  document.addEventListener('visibilitychange', saatTampak);
  addEventListener('online', segarkan);
  tanya().then(buka);

  return {
    tanya,
    // Dipanggil 4 kali per detik selama suara tidak masuk. Yang baru saja memberi kabar tidak ditanya lagi, karena
    // tiap pertanyaan ikut memakan jatah harian server.
    periksa: () => { if (Date.now() - hidup > 3_000) periksa(4_000); },
    // Server memutus sambungan yang mengirim perintah sebelum kuncinya diterima.
    kirim(isi) {
      if (ws?.readyState !== 1 || !diakui) return false;
      ws.send(JSON.stringify(isi));
      return true;
    },
  };
}

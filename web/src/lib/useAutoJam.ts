import { useEffect, useRef, useState } from "react";
import { MENIT_PER_JP } from "./format";

/* ---------- Jam mengajar form presensi: selesai = mulai + JP × menit/JP ----------
   Dipakai bersama form Presensi Mengajar & Presensi Piket. Satu aturan
   yang sama dengan penurunan akhir terencana di server (selesaiEfektif
   memakai tanggal + jam selesai tersimpan, dan JP dibayar dihitung dari
   durasi nyata), jadi yang tampil di form tidak pernah basi:

   - "Pukul selesai mengajar" SELALU dihitung ulang =
     jam mulai + jumlah JP × menit per JP, setiap kali JP (stepper)
     atau jam mulai berubah.
   - Nilai awal jam mulai = jam WIB saat halaman diakses; selama guru
     BELUM menyentuh isian apa pun, jam mulai terus mengikuti waktu
     terbaru (disegarkan tiap ±30 detik + saat halaman kembali
     terlihat/fokus) dan jam selesai ikut bergeser dengan rumus sama.
   - Bila guru mengubah jam selesai SENDIRI, editannya dihormati —
     sampai ia mengubah JP atau jam mulai lagi; perubahan itu
     menghitung ulang jam selesai dan menghapus status edit manual. */

/** "HH:MM" WIB (Asia/Jakarta) saat ini — selalu berpisah titik dua. */
export function jamWIBSekarang(): string {
  const s = new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta",
  }).format(new Date());
  // Locale id-ID memisahkan jam dengan TITIK ("02.49") di banyak mesin,
  // dan siklus h24 bisa menghasilkan "24:xx" — ekstrak angkanya dan
  // normalkan agar selalu sah sebagai nilai isian jam (00:00–23:59).
  const m = s.match(/(\d{1,2})[.:](\d{2})/);
  if (!m) return "00:00";
  const hh = m[1] === "24" ? "00" : m[1].padStart(2, "0");
  return `${hh}:${m[2]}`;
}

/** Tambah menit ke "HH:MM" (membungkus melewati tengah malam). */
export function tambahMenit(hhmm: string, menit: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const total = (((h * 60 + m + menit) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Durasi sesi (menit) dari jumlah JP × menit per JP, dengan penjaga
 *  nilai sah yang sama seperti server (JP 1–8, menit per JP 1–240). */
function durasiDariJp(jp: number, menitPerJp: number): number {
  const j = Number.isInteger(jp) && jp >= 1 && jp <= 8 ? jp : 1;
  const m =
    Number.isInteger(menitPerJp) && menitPerJp >= 1 && menitPerJp <= 240
      ? menitPerJp
      : MENIT_PER_JP;
  return j * m;
}

export function useAutoJam(jp = 1, menitPerJp = MENIT_PER_JP) {
  const [jam, setJam] = useState(() => {
    const kini = jamWIBSekarang();
    return { start: kini, end: tambahMenit(kini, durasiDariJp(jp, menitPerJp)) };
  });
  const startTouched = useRef(false);
  // Jam selesai diubah manual oleh guru → dihormati sampai JP atau
  // jam mulai berubah lagi.
  const endManual = useRef(false);
  const jpRef = useRef(jp);
  jpRef.current = jp;
  const menitRef = useRef(menitPerJp);
  menitRef.current = menitPerJp;

  // JP berubah → jam selesai SELALU dihitung ulang dari jam mulai
  // yang sedang tampil; status edit manual jam selesai gugur.
  useEffect(() => {
    endManual.current = false;
    setJam((j) =>
      j.start
        ? { ...j, end: tambahMenit(j.start, durasiDariJp(jp, menitRef.current)) }
        : j
    );
  }, [jp]);

  // menit_per_jp selesai dimuat dari pengaturan → samakan jam selesai
  // selama guru belum mengedit jam selesai sendiri.
  useEffect(() => {
    if (endManual.current) return;
    setJam((j) =>
      j.start
        ? { ...j, end: tambahMenit(j.start, durasiDariJp(jpRef.current, menitPerJp)) }
        : j
    );
  }, [menitPerJp]);

  // Ikuti waktu terbaru selama belum ada editan manual sama sekali.
  useEffect(() => {
    const segarkan = () => {
      if (startTouched.current || endManual.current) return;
      const kini = jamWIBSekarang();
      setJam({
        start: kini,
        end: tambahMenit(kini, durasiDariJp(jpRef.current, menitRef.current)),
      });
    };
    const id = setInterval(segarkan, 30000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") segarkan();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", segarkan);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", segarkan);
    };
  }, []);

  function ubahStart(v: string) {
    startTouched.current = true;
    // Mengubah jam mulai menghitung ulang jam selesai (JP × menit per
    // JP) dan menghapus status edit manual jam selesai.
    endManual.current = false;
    setJam((j) => ({
      start: v,
      end: v ? tambahMenit(v, durasiDariJp(jpRef.current, menitRef.current)) : j.end,
    }));
  }

  function ubahEnd(v: string) {
    endManual.current = true;
    setJam((j) => ({ ...j, end: v }));
  }

  return { start: jam.start, end: jam.end, ubahStart, ubahEnd };
}

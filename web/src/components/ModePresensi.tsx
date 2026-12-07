"use client";
import { useRouter } from "next/navigation";

/* ---------- Pemilih Mode Presensi: Mengajar ⇄ Piket ----------
   Kontrol segmen dua pilihan dengan gaya yang sama persis seperti
   switch mode Admin/Guru di Shell (kelas .mode-switch + varian
   .mode-presensi): segmen aktif terisi primary-container, target
   ketuk ≥44px. Dipakai bersama oleh form Presensi Mengajar
   (/guru/absen) dan form Presensi Piket (/guru/piket) — mengetuk
   segmen lain berpindah rute ke mode itu; isi form yang belum
   terkirim tidak dipertahankan antar-mode (pindah halaman biasa). */

/* Ikon garis SVG gaya Stitch: stroke 1.8, ujung membulat, currentColor —
   pola yang sama dengan NavIcon di Shell.tsx & ikon form presensi. */
function LineIcon({ size = 18, children }: { size?: number; children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/* Buku: segmen Presensi Mengajar. */
const BookIcon = ({ size = 18 }: { size?: number }) => (
  <LineIcon size={size}>
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4H6.5A2.5 2.5 0 0 0 4 6.5v13Z" />
    <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
  </LineIcon>
);

/* Dua panah bertukar arah: segmen Presensi Piket (sama seperti ikon
   "swap" di Shell). */
const SwapIcon = ({ size = 18 }: { size?: number }) => (
  <LineIcon size={size}>
    <path d="M7 4.5 3.5 8 7 11.5" />
    <path d="M3.8 8h13.4" />
    <path d="m17 12.5 3.5 3.5-3.5 3.5" />
    <path d="M20.2 16H6.8" />
  </LineIcon>
);

export type ModePresensiAktif = "mengajar" | "piket";

export default function ModePresensi({ active }: { active: ModePresensiAktif }) {
  const router = useRouter();
  return (
    <div className="mode-switch mode-presensi" role="group" aria-label="Pilih mode presensi">
      <button
        type="button"
        className={active === "mengajar" ? "active" : ""}
        aria-pressed={active === "mengajar"}
        onClick={() => {
          if (active !== "mengajar") router.push("/guru/absen");
        }}
      >
        <BookIcon size={18} />
        <span>Presensi Mengajar</span>
      </button>
      <button
        type="button"
        className={active === "piket" ? "active" : ""}
        aria-pressed={active === "piket"}
        onClick={() => {
          if (active !== "piket") router.push("/guru/piket");
        }}
      >
        <SwapIcon size={18} />
        <span>Presensi Piket</span>
      </button>
    </div>
  );
}

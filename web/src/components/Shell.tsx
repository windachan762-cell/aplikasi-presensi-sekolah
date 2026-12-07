"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import Logo from "@/components/Logo";
import PushBridge from "@/components/PushBridge";
import { LoadingScreen } from "@/components/Loading";
import { useToast } from "@/components/Toast";
import { refreshSessionOnce } from "@/lib/api";
import type { EffectiveAccess, Profile } from "@/lib/types";
import { estimateAccess } from "@/lib/types";
import { inisialNama } from "@/lib/format";

/* Ikon garis SVG gaya Stitch: stroke konsisten 1.8, ujung membulat,
   mengikuti warna teks (currentColor). Bukan emoji. */
const ICON_PATHS: Record<string, React.ReactNode> = {
  /* Lonceng: menu Notifikasi (push FCM). */
  bell: (
    <>
      <path d="M6 9.5a6 6 0 1 1 12 0c0 4 1.2 5.4 2 6.5H4c.8-1.1 2-2.5 2-6.5Z" />
      <path d="M10 19a2.2 2.2 0 0 0 4 0" />
    </>
  ),
  dashboard: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.8" />
    </>
  ),
  shieldCheck: (
    <>
      <path d="M12 3.4 5.2 5.7v5.4c0 4.4 2.9 7.4 6.8 9.1 3.9-1.7 6.8-4.7 6.8-9.1V5.7L12 3.4Z" />
      <path d="m9.1 11.7 2 2 3.7-3.9" />
    </>
  ),
  check: (
    <>
      <path d="m4.5 12.5 5 5 10-11" />
    </>
  ),
  /* Mata: melihat dokumen — tombol Pratinjau slip. */
  eye: (
    <>
      <path d="M2.8 12S6 5.8 12 5.8 21.2 12 21.2 12 18 18.2 12 18.2 2.8 12 2.8 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11" />
      <path d="m6.5 10.5 5.5 5.5 5.5-5.5" />
      <path d="M4.5 20h15" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  flag: (
    <>
      <path d="M5.5 21V4" />
      <path d="M5.5 4.8c4.5-2.4 7 2.2 12.5 0v8.6c-5.5 2.2-8-2.4-12.5 0" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8.4" r="3.4" />
      <path d="M3.6 19.4c.6-2.9 2.7-4.4 5.4-4.4s4.8 1.5 5.4 4.4" />
      <path d="M15.4 5.5a3.4 3.4 0 0 1 0 5.8" />
      <path d="M17.7 15.3c1.4.7 2.3 2 2.7 4.1" />
    </>
  ),
  /* Buku tertutup: katalog mapel — item navigasi Setting Mapel. */
  book: (
    <>
      <path d="M4.5 5.3A2.3 2.3 0 0 1 6.8 3H20v15H6.8a2.3 2.3 0 0 0-2.3 2.3V5.3Z" />
      <path d="M4.5 18.2A2.3 2.3 0 0 1 6.8 15.9H20" />
    </>
  ),
  /* Medali + pita: katalog jabatan — item navigasi Setting Jabatan. */
  award: (
    <>
      <circle cx="12" cy="9" r="5.5" />
      <path d="m8.9 13.4-1.7 7.1 4.8-2.7 4.8 2.7-1.7-7.1" />
    </>
  ),
  banknote: (
    <>
      <rect x="3" y="6.5" width="18" height="11" rx="2" />
      <circle cx="12" cy="12" r="2.6" />
      <path d="M6.3 9.6h.01M17.7 14.4h.01" />
    </>
  ),
  table: (
    <>
      <rect x="4" y="3.5" width="16" height="17" rx="2" />
      <path d="M4 9.3h16M4 14.6h16M9.4 9.3v11.2M14.8 9.3v11.2" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15.5" r="4.6" />
      <path d="m11.3 12.2 8-8" />
      <path d="M16.6 5.6l2.9 2.9M14.2 8l2.4 2.4" />
    </>
  ),
  home: (
    <>
      <path d="m4 11.2 8-6.7 8 6.7" />
      <path d="M6.2 9.7V19a1 1 0 0 0 1 1h9.6a1 1 0 0 0 1-1V9.7" />
      <path d="M10 20v-4.8h4V20" />
    </>
  ),
  camera: (
    <>
      <path d="M3 8.2A1.7 1.7 0 0 1 4.7 6.5h1.4l1.6-2.3a1 1 0 0 1 .8-.4h7a1 1 0 0 1 .8.4l1.6 2.3h1.4A1.7 1.7 0 0 1 21 8.2V18a1.7 1.7 0 0 1-1.7 1.7H4.7A1.7 1.7 0 0 1 3 18V8.2Z" />
      <circle cx="12" cy="13" r="3.3" />
    </>
  ),
  history: (
    <>
      <path d="M4.7 6.3A8.4 8.4 0 1 1 3.6 12" />
      <path d="M3.5 3.7v4h4" />
      <path d="M12 7.8V12l2.9 1.8" />
    </>
  ),
  /* Dua panah bertukar arah: guru bertukar peran — ikon Presensi Piket. */
  swap: (
    <>
      <path d="M7 4.5 3.5 8 7 11.5" />
      <path d="M3.8 8h13.4" />
      <path d="m17 12.5 3.5 3.5-3.5 3.5" />
      <path d="M20.2 16H6.8" />
    </>
  ),
  wallet: (
    <>
      <path d="M4.5 7A2.5 2.5 0 0 1 7 4.5h10.2a1.3 1.3 0 0 1 0 2.6H7" />
      <path d="M4.5 7v9.7A2.8 2.8 0 0 0 7.3 19.5h11.9a1.3 1.3 0 0 0 1.3-1.3v-7.9a1.3 1.3 0 0 0-1.3-1.3H7A2.5 2.5 0 0 1 4.5 6.5V7Z" />
      <circle cx="16.7" cy="14.1" r="1.15" fill="currentColor" stroke="none" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 9.8h17M8 3v4M16 3v4" />
      <path d="M7.2 13.4h.01M12 13.4h.01M16.8 13.4h.01M7.2 16.8h.01M12 16.8h.01" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3.8 8.2 4.4L12 12.6 3.8 8.2 12 3.8Z" />
      <path d="m4.9 12.9 7.1 3.8 7.1-3.8" />
      <path d="m4.9 16.7 7.1 3.8 7.1-3.8" />
    </>
  ),
  /* Perisai polos: segmen mode Admin pada switch dwi-peran. */
  shield: (
    <>
      <path d="M12 3.4 5.2 5.7v5.4c0 4.4 2.9 7.4 6.8 9.1 3.9-1.7 6.8-4.7 6.8-9.1V5.7L12 3.4Z" />
    </>
  ),
  /* Topi wisuda (mortarboard + tali): segmen mode Guru pada switch. */
  gradCap: (
    <>
      <path d="m12 4.6 9.2 4.6L12 13.8 2.8 9.2 12 4.6Z" />
      <path d="M6.4 11.7v3.5c0 1.6 2.5 2.9 5.6 2.9s5.6-1.3 5.6-2.9v-3.5" />
      <path d="M21.2 9.2v4.4" />
    </>
  ),
  /* Pintu terbuka + panah keluar ke kanan: terbaca "keluar akun". */
  logout: (
    <>
      <path d="M10 20.5H6.2A2.2 2.2 0 0 1 4 18.3V5.7A2.2 2.2 0 0 1 6.2 3.5H10" />
      <path d="m15.2 16.8 4.8-4.8-4.8-4.8" />
      <path d="M19.8 12H9.5" />
    </>
  ),
  /* Gembok: penanda "Sesi terenkripsi" di kaki halaman autentikasi. */
  lock: (
    <>
      <path d="M8 10.8V7.6a4 4 0 0 1 8 0v3.2" />
      <rect x="5" y="10.8" width="14" height="9.4" rx="2" />
      <circle cx="12" cy="15.5" r="1.25" fill="currentColor" stroke="none" />
    </>
  ),
  /* Silinder basis data: item navigasi Backup & Data. */
  database: (
    <>
      <ellipse cx="12" cy="5.4" rx="7.4" ry="2.7" />
      <path d="M4.6 5.4v13.2c0 1.5 3.3 2.7 7.4 2.7s7.4-1.2 7.4-2.7V5.4" />
      <path d="M4.6 12c0 1.5 3.3 2.7 7.4 2.7s7.4-1.2 7.4-2.7" />
    </>
  ),
  /* Gerigi: item navigasi Pengaturan (akun pribadi) di semua menu. */
  gear: (
    <>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
};

export function NavIcon({ name, size = 22 }: { name: string; size?: number }) {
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
      {ICON_PATHS[name]}
    </svg>
  );
}

/* ---------- Switch mode Admin ⇄ Guru (khusus akun dwi-peran) ----------
   Kontrol segmen dua pilihan: segmen Admin berikon PERISAI, segmen Guru
   berikon TOPI WISUDA — isi tombolnya memang berbeda ikon & label.
   Mode murni urusan tampilan/navigasi; izin tetap diperiksa server.
   Pilihan disimpan di localStorage agar bertahan antar kunjungan. */
export type ViewMode = "admin" | "guru";
export const MODE_KEY = "presensi-mode";

export function ModeSwitch({
  mode,
  onSwitch,
  className = "",
}: {
  mode: ViewMode;
  onSwitch: (m: ViewMode) => void;
  className?: string;
}) {
  return (
    <div className="mode-switch-wrap">
      {/* Label penjelas: tanpa ini pengguna dwi-peran tidak tahu segmen
          kecil ini adalah pintu ke menu mengajar (laporan bug user). */}
      <span className="mode-switch-caption" aria-hidden="true">
        Mode tampilan
      </span>
      <div className={`mode-switch ${className}`} role="group" aria-label="Pilih mode tampilan">
        <button
          type="button"
          className={mode === "admin" ? "active" : ""}
          aria-pressed={mode === "admin"}
          onClick={() => onSwitch("admin")}
        >
          <NavIcon name="shield" size={19} />
          <span>Admin</span>
        </button>
        <button
          type="button"
          className={mode === "guru" ? "active" : ""}
          aria-pressed={mode === "guru"}
          onClick={() => onSwitch("guru")}
        >
          <NavIcon name="gradCap" size={19} />
          <span>Guru</span>
        </button>
      </div>
    </div>
  );
}

/* ---------- Blok identitas pengguna (sidebar & topbar) ----------
   Tampilan profesional yang sama di mode Admin maupun Guru:
   lingkaran avatar berisi inisial nama, nama semibold satu baris
   (ellipsis aman), email redup di bawahnya, dan akses sebagai
   lencana pil terpisah — Admin (primer) + Mengajar (netral) untuk
   akun dwi-peran; satu pil untuk akun satu peran. Jabatan akun
   (profile.positions dari /api/auth/me) tampil sebagai pil amber
   berikon medali SETELAH pil peran; tanpa jabatan, baris pil hanya
   berisi pil peran seperti sebelumnya. Teks sambung
   "Nama · email · Akses: …" yang lama sudah tidak dipakai. */
export function UserIdentity({
  profile,
  access,
}: {
  profile: Profile;
  access: EffectiveAccess | null;
}) {
  const pills: { label: string; primary: boolean }[] = [];
  if (access?.isAdmin) pills.push({ label: "Admin", primary: true });
  if (access?.canTeach)
    pills.push({ label: access.isAdmin ? "Mengajar" : "Guru", primary: false });
  const positions = profile.positions ?? [];
  return (
    <div className="who-id">
      <span className="who-avatar" aria-hidden="true">
        {inisialNama(profile.full_name)}
      </span>
      <span className="who-text">
        <span className="who-name">{profile.full_name}</span>
        {profile.email && <span className="who-email">{profile.email}</span>}
        {(pills.length > 0 || positions.length > 0) && (
          <span className="who-pills">
            {pills.map((p) => (
              <span key={p.label} className={`id-pill${p.primary ? " primary" : ""}`}>
                {p.label}
              </span>
            ))}
            {positions.map((name) => (
              <span key={name} className="id-pill position">
                <NavIcon name="award" size={12} />
                <span className="id-pill-txt">{name}</span>
              </span>
            ))}
          </span>
        )}
      </span>
    </div>
  );
}

const ADMIN_NAV = [
  { href: "/admin", label: "Ringkasan", icon: "dashboard" },
  { href: "/admin/verifikasi", label: "Verifikasi Presensi", icon: "shieldCheck" },
  { href: "/admin/guru", label: "Data Guru & Mapel", icon: "users" },
  { href: "/admin/mapel", label: "Setting Mapel", icon: "book" },
  { href: "/admin/jabatan", label: "Setting Jabatan", icon: "award" },
  { href: "/admin/honor", label: "Honor & Penyesuaian", icon: "banknote" },
  { href: "/admin/slip", label: "Slip Gaji Guru", icon: "wallet" },
  { href: "/admin/libur", label: "Libur", icon: "calendar" },
  { href: "/admin/jadwal", label: "Jadwal Pelajaran", icon: "calendar" },
  { href: "/admin/notifikasi", label: "Notifikasi", icon: "bell" },
  { href: "/admin/rekap", label: "Rekap & Export", icon: "table" },
  { href: "/admin/riwayat", label: "Riwayat Presensi Semua Guru", icon: "history" },
  { href: "/admin/keamanan", label: "Akun & Keamanan", icon: "key" },
  { href: "/admin/backup", label: "Backup & Data", icon: "database" },
  { href: "/admin/pengaturan", label: "Pengaturan", icon: "gear" },
];
const GURU_NAV = [
  { href: "/guru", label: "Beranda", icon: "home" },
  { href: "/guru/absen", label: "Presensi Mengajar", icon: "camera" },
  { href: "/guru/piket", label: "Presensi Piket", icon: "swap" },
  { href: "/guru/riwayat", label: "Riwayat", icon: "history" },
  { href: "/guru/honor", label: "Slip Honor", icon: "wallet" },
  { href: "/guru/slip", label: "Slip Gaji", icon: "banknote" },
  { href: "/guru/pengaturan", label: "Pengaturan", icon: "gear" },
];

/* Judul halaman (H1 topbar) per rute — sebelumnya H1 selalu label area
   ("Panel Admin"/"Halaman Guru") sehingga halaman seperti Pengaturan
   tampil berjudul salah. Rute tak dikenal jatuh ke label area. */
const PAGE_TITLES: Record<string, string> = {
  "/admin": "Panel Admin",
  "/admin/verifikasi": "Verifikasi Presensi",
  "/admin/guru": "Data Guru & Mapel",
  "/admin/mapel": "Setting Mapel",
  "/admin/jabatan": "Setting Jabatan",
  "/admin/honor": "Honor & Penyesuaian",
  "/admin/slip": "Slip Gaji Guru",
  "/admin/libur": "Libur",
  "/admin/jadwal": "Jadwal Pelajaran",
  "/admin/notifikasi": "Notifikasi",
  "/admin/rekap": "Rekap & Export",
  "/admin/riwayat": "Riwayat Presensi Semua Guru",
  "/admin/keamanan": "Akun & Keamanan",
  "/admin/backup": "Backup & Data",
  "/admin/pengaturan": "Pengaturan",
  "/guru": "Halaman Guru",
  "/guru/absen": "Presensi Mengajar",
  "/guru/piket": "Presensi Piket",
  "/guru/riwayat": "Riwayat",
  "/guru/honor": "Slip Honor",
  "/guru/slip": "Slip Gaji Saya",
  "/guru/jadwal": "Jadwal Pelajaran",
  "/guru/pengaturan": "Pengaturan",
  "/guru/ganti-sandi": "Pengaturan",
};

export function ConfigNotice({ configured }: { configured: boolean }) {
  if (configured) return null;
  return (
    <div className="notice">
      Database Turso belum dikonfigurasi — isi <code>TURSO_DATABASE_URL</code> dan{" "}
      <code>TURSO_AUTH_TOKEN</code> (lihat README) agar data &amp; login berfungsi.
      Tampilan tetap bisa ditinjau.
    </div>
  );
}

export default function Shell({
  profile,
  access,
  configured = true,
  area,
  children,
}: {
  profile: Profile | null;
  access?: EffectiveAccess | null;
  configured?: boolean;
  area: "admin" | "guru";
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  // Menu mengikuti AKSES EFEKTIF yang terdeteksi otomatis dari data akun
  // (dari server via /api/auth/me). Mode tinjau tanpa profil: ikuti area.
  const acc: EffectiveAccess | null = profile ? access ?? estimateAccess(profile) : null;
  const dual = !!acc?.isAdmin && !!acc?.canTeach;

  /* Mode tampilan akun dwi-peran: mengikuti awalan URL saat ini
     (/admin… → Admin, /guru… → Guru) agar membuka URL mode lain secara
     langsung tidak membingungkan; pilihan juga disimpan di
     localStorage (dipakai saat aplikasi dibuka dari halaman depan).
     Tanpa awalan URL & tanpa simpanan: mengikuti area halaman. */
  const urlMode: ViewMode | null = pathname?.startsWith("/guru")
    ? "guru"
    : pathname?.startsWith("/admin")
      ? "admin"
      : null;
  const [savedMode, setSavedMode] = useState<ViewMode | null>(null);
  useEffect(() => {
    try {
      const v = window.localStorage.getItem(MODE_KEY);
      if (v === "admin" || v === "guru") setSavedMode(v);
    } catch {
      /* localStorage tidak tersedia — mode cukup dari URL */
    }
  }, []);
  useEffect(() => {
    if (!dual || !urlMode) return;
    setSavedMode(urlMode);
    try {
      window.localStorage.setItem(MODE_KEY, urlMode);
    } catch {
      /* abaikan */
    }
  }, [dual, urlMode]);
  const mode: ViewMode = urlMode ?? savedMode ?? (area === "guru" ? "guru" : "admin");

  async function switchMode(next: ViewMode) {
    if (next === mode) return;
    setSavedMode(next);
    try {
      window.localStorage.setItem(MODE_KEY, next);
    } catch {
      /* abaikan */
    }
    // Segarkan sesi DULU sebelum navigasi: middleware membaca klaim
    // adm/tch dari access cookie (JWT, umur ≤15 menit). Klaim basi —
    // mis. tautan guru baru dipasang — akan memantulkan /guru kembali
    // ke /admin. POST /api/auth/refresh menerbitkan access cookie baru
    // dengan klaim yang dihitung ulang dari data akun terkini di
    // server. Gagal refresh tidak membatalkan perpindahan: navigasi
    // tetap dicoba dan gerbang yang memutuskan.
    try {
      await fetch("/api/auth/refresh", {
        method: "POST",
        credentials: "same-origin",
      });
    } catch {
      /* abaikan — navigasi tetap dicoba */
    }
    router.push(next === "admin" ? "/admin" : "/guru");
  }

  // Akun dwi-peran: grup ADMIN mengikuti MODE aktif. Grup MENGAJAR di
  // sidebar kini SELALU tampil untuk akun dwi-peran (mode Admin maupun
  // Guru) — menu mengajar tidak lagi bergantung pada saklar mode
  // (perbaikan laporan user: akun pemilik+admin+pengajar tetap tidak
  // menemukan menu Presensi karena grup ini dulu hanya muncul di mode
  // Guru). Mode tetap mengatur grup admin, tabbar, dan beranda bawaan.
  // Akun satu peran: seperti sebelumnya, mengikuti aksesnya.
  const showAdmin = acc ? (dual ? mode === "admin" : acc.isAdmin) : area === "admin";
  const showGuru = acc ? (dual ? true : acc.canTeach) : area === "guru";

  /* Navigasi dari grup "Menu Mengajar" saat mode Admin aktif:
     segarkan sesi DULU (klaim tch pada access cookie bisa basi ≤15
     menit dan middleware akan memantulkan /guru/** kembali ke
     /admin), baru pindah — pola yang sama seperti switchMode.
     Gagal refresh tidak membatalkan perpindahan. */
  async function goTeach(e: React.MouseEvent, href: string) {
    e.preventDefault();
    try {
      await refreshSessionOnce();
    } catch {
      /* abaikan — navigasi tetap dicoba */
    }
    router.push(href);
  }

  /* ---------- Keluar: modal konfirmasi aplikasi + layar keluar ----------
     Dialog bawaan browser (confirm) TIDAK dipakai lagi untuk logout:
     tampilannya asing (bahasa Inggris, URL mentah) dan halaman masih
     terlihat samar di belakangnya. Alur barunya:
       tombol Keluar → modal konfirmasi buatan aplikasi (backdrop pekat,
       halaman di belakang tidak terlihat) → tekan "Keluar" → layar
       keluar opak 100% menutup seluruh halaman selama POST
       /api/auth/logout berjalan → pindah ke /login.
     Bila permintaan GAGAL: overlay hilang, toast error tampil, user
     tetap di halaman — keberhasilan tidak dipalsukan. Endpoint &
     pencabutan sesi di server tidak berubah. */
  const toast = useToast();
  const [logoutStage, setLogoutStage] = useState<"idle" | "confirm" | "leaving">("idle");

  // Esc menutup modal (hanya pada tahap konfirmasi) + kunci gulir latar
  // selama modal / layar keluar tampil.
  useEffect(() => {
    if (logoutStage === "idle") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && logoutStage === "confirm") setLogoutStage("idle");
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [logoutStage]);

  async function doLogout() {
    setLogoutStage("leaving");
    try {
      const res = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!res.ok) throw new Error("logout gagal");
      // Sesi sudah dicabut server; layar keluar tetap menutup halaman
      // sampai navigasi ke /login benar-benar terjadi.
      router.replace("/login");
    } catch {
      setLogoutStage("idle");
      toast.error("Gagal keluar dari akun. Periksa koneksi internet Anda, lalu coba lagi.");
    }
  }

  /* Tabbar bawah: SELALU 5 slot simetris mengikuti mode tampilan —
     2 kiri + BERANDA (ikon rumah, tombol tengah menonjol) + 2 kanan.
     Mode Admin: Verifikasi · Rekap · [RUMAH→/admin] · Data Guru · Pengaturan
     Mode Guru:  Presensi · Riwayat · [RUMAH→/guru] · Honor · Pengaturan
     Akun satu peran mengikuti susunan modenya (guru murni kini juga
     mendapat tab Beranda rumah di tengah — disengaja). Mode ditentukan
     dari mode switch (dwi-peran) atau akses tunggal akun; tanpa profil
     (mode tinjau) mengikuti area halaman. */
  type Tab = { href: string; label: string; icon: string; center?: boolean };
  const tabMode: ViewMode = dual
    ? mode
    : acc
      ? acc.isAdmin
        ? "admin"
        : acc.canTeach
          ? "guru"
          : area
      : area;
  const tabs: Tab[] =
    tabMode === "admin"
      ? [
          { href: "/admin/verifikasi", label: "Verifikasi", icon: "shieldCheck" },
          { href: "/admin/rekap", label: "Rekap", icon: "table" },
          { href: "/admin", label: "Beranda", icon: "home", center: true },
          { href: "/admin/guru", label: "Data Guru", icon: "users" },
          { href: "/admin/pengaturan", label: "Pengaturan", icon: "gear" },
        ]
      : [
          { href: "/guru/absen", label: "Presensi", icon: "camera" },
          { href: "/guru/riwayat", label: "Riwayat", icon: "history" },
          { href: "/guru", label: "Beranda", icon: "home", center: true },
          { href: "/guru/honor", label: "Honor", icon: "wallet" },
          { href: "/guru/pengaturan", label: "Pengaturan", icon: "gear" },
        ];

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand" style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <Logo size={40} className="sidebar-logo" />
          <span>
            Presensi &amp; Gaji Guru
            <small>YPP Iqomatur Risalah Daringan</small>
          </span>
        </div>
        {profile && <UserIdentity profile={profile} access={acc} />}
        {dual && <ModeSwitch mode={mode} onSwitch={switchMode} className="mode-switch-side" />}
        {showAdmin && (
          <>
            <div style={{ marginTop: 18 }} />
            <nav>
              <div className="group">Panel Admin</div>
              {ADMIN_NAV.map((n) => (
                <Link key={n.href} href={n.href} className={pathname === n.href ? "active" : ""}>
                  <span className="nav-ic">
                    <NavIcon name={n.icon} size={20} />
                  </span>
                  {n.label}
                </Link>
              ))}
            </nav>
          </>
        )}
        {showGuru && (
          <nav>
            <div className="group">{dual ? "Menu Mengajar" : "Menu Guru"}</div>
            {GURU_NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                className={pathname === n.href ? "active" : ""}
                onClick={dual && mode === "admin" ? (e) => goTeach(e, n.href) : undefined}
              >
                <span className="nav-ic">
                  <NavIcon name={n.icon} size={20} />
                </span>
                {n.label}
              </Link>
            ))}
          </nav>
        )}
        <div className="sidebar-logout">
          <button
            type="button"
            className="logout-btn logout-btn-side"
            onClick={() => setLogoutStage("confirm")}
            aria-label="Keluar dari akun"
          >
            <NavIcon name="logout" size={20} />
            <span>Keluar</span>
          </button>
        </div>
      </aside>
      <div className="main">
        <div className="topbar">
          <h1>
            {(pathname && PAGE_TITLES[pathname]) ||
              (area === "admin" ? "Panel Admin" : "Halaman Guru")}
          </h1>
          {dual && (
            <div className="topbar-switch">
              <ModeSwitch mode={mode} onSwitch={switchMode} />
            </div>
          )}
          <div className="topbar-side">
            {profile ? (
              <UserIdentity profile={profile} access={acc} />
            ) : (
              <div className="who">Mode tinjau</div>
            )}
            <button
              type="button"
              className="logout-btn"
              onClick={() => setLogoutStage("confirm")}
              aria-label="Keluar dari akun"
              title="Keluar dari akun"
            >
              <NavIcon name="logout" size={20} />
              <span>Keluar</span>
            </button>
          </div>
        </div>
        <ConfigNotice configured={configured} />
        <PushBridge />
        {children}
      </div>
      <nav className="tabbar" aria-label="Navigasi utama">
        {tabs.map((t) => {
          const aktif = pathname === t.href;
          if (t.center) {
            /* Tombol tengah MENONJOL: lingkaran terangkat berisi ikon
               rumah putih di atas warna primary + label kecil "Beranda"
               selalu tampak di bawahnya. Aktif: cincin penanda menyala. */
            return (
              <Link
                key={t.href + t.label}
                href={t.href}
                className={`tab-home${aktif ? " active" : ""}`}
                aria-label={t.label}
                aria-current={aktif ? "page" : undefined}
              >
                <span className="tab-home-circle">
                  <NavIcon name={t.icon} size={26} />
                </span>
                <span className="tab-home-label">{t.label}</span>
              </Link>
            );
          }
          return (
            <Link
              key={t.href + t.label}
              href={t.href}
              className={aktif ? "active" : ""}
              aria-label={t.label}
              aria-current={aktif ? "page" : undefined}
            >
              <span className="tab-ic">
                <NavIcon name={t.icon} size={23} />
              </span>
              <span className="tab-label" aria-hidden={!aktif}>
                {t.label}
              </span>
            </Link>
          );
        })}
      </nav>
      {logoutStage === "confirm" && (
        <div className="logout-backdrop" onClick={() => setLogoutStage("idle")}>
          <div
            className="logout-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="logout-modal-ic">
              <NavIcon name="logout" size={30} />
            </span>
            <h2 id="logout-modal-title">Keluar dari akun?</h2>
            <p>
              Sesi Anda di perangkat ini akan berakhir. Untuk masuk kembali, Anda perlu
              memasukkan email dan kata sandi Anda.
            </p>
            <div className="actions logout-actions">
              <button
                type="button"
                className="btn ghost"
                autoFocus
                onClick={() => setLogoutStage("idle")}
              >
                Batal
              </button>
              <button type="button" className="btn danger" onClick={doLogout}>
                <NavIcon name="logout" size={19} />
                Keluar
              </button>
            </div>
          </div>
        </div>
      )}
      {logoutStage === "leaving" && (
        <div className="logout-overlay">
          <LoadingScreen label="Sedang keluar" />
        </div>
      )}
    </div>
  );
}

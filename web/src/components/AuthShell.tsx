import type { ReactNode } from "react";
import Logo from "@/components/Logo";
import { NavIcon } from "@/components/Shell";

/**
 * Kerangka halaman autentikasi: logo sekolah resmi besar di tengah di
 * atas judul aplikasi dan nama yayasan (rata tengah, hierarki rapi),
 * kolom tengah maks 448px, footer sesi/WIB. Logo berasal dari komponen
 * Logo bersama (/api/logo) — ikut berubah bila admin mengganti logo.
 */
export default function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="login-wrap">
      <header className="auth-col auth-brand">
        <Logo size={96} className="auth-logo" />
        <div>
          <h1>Presensi &amp; Gaji Guru</h1>
          <p>YPP Iqomatur Risalah • SMP &amp; SMA</p>
        </div>
      </header>
      <main className="auth-main">
        <div className="auth-col">{children}</div>
      </main>
      <footer className="auth-col auth-footer">
        <span className="auth-footer-line">
          <NavIcon name="lock" size={14} />
          Sesi terenkripsi • Zona waktu WIB (Asia/Jakarta)
        </span>
      </footer>
    </div>
  );
}

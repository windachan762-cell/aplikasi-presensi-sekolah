"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Logo from "@/components/Logo";

/**
 * Komponen loading BERSAMA seluruh aplikasi (satu sumber kebenaran):
 * - LoadingScreen: logo sekolah bernapas halus + ring putar tipis
 *   primary, teks "Memuat" dengan titik beranimasi, dan bilah progres
 *   tipis tak tentu. Murni CSS (globals.css: .load-*), tanpa library,
 *   dan animasinya mati otomatis pada prefers-reduced-motion.
 * - SkeletonCards / SkeletonStats / SkeletonTable: kerangka berkedip
 *   lembut mengikuti bentuk konten halaman daftar/kartu.
 * - LoadError: keadaan gagal memuat — pesan + tombol coba lagi
 *   (pengganti "memuat selamanya").
 * - useFirstLoad: hook pemuatan awal halaman: menjalankan fungsi muat
 *   sekali saat siap, menangkap kegagalannya sebagai `error`.
 */

export function LoadingDots() {
  return (
    <span className="load-dots" aria-hidden="true">
      <span>.</span>
      <span>.</span>
      <span>.</span>
    </span>
  );
}

export function LoadingScreen({
  label = "Memuat",
  full = false,
}: {
  label?: string;
  full?: boolean;
}) {
  return (
    <div className={full ? "load-screen load-screen-full" : "load-screen"} role="status" aria-live="polite">
      <div className="load-logo-ring">
        <span className="load-ring" aria-hidden="true" />
        <span className="load-logo">
          <Logo size={64} />
        </span>
      </div>
      <div className="load-label">
        {label}
        <LoadingDots />
      </div>
      <div className="load-bar" aria-hidden="true">
        <span />
      </div>
    </div>
  );
}

export function LoadError({ message, onRetry }: { message?: string; onRetry: () => void }) {
  return (
    <div className="load-error" role="alert">
      <p>{message || "Gagal memuat data. Periksa koneksi internet Anda, lalu coba lagi."}</p>
      <button className="btn small" onClick={onRetry}>
        Coba lagi
      </button>
    </div>
  );
}

/** Kerangka kartu daftar (mis. antrean verifikasi, pengajuan sandi). */
export function SkeletonCards({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skel-wrap" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div className="card skel-card" key={i}>
          <div className="skel skel-thumb" />
          <div className="skel-lines">
            <div className="skel skel-line" style={{ width: "55%" }} />
            <div className="skel skel-line" style={{ width: "85%" }} />
            <div className="skel skel-line" style={{ width: "40%" }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Kerangka baris tabel sederhana. */
export function SkeletonTable({ rows = 5 }: { rows?: number }) {
  return (
    <div className="skel-wrap" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div className="skel skel-line" key={i} style={{ width: `${92 - (i % 3) * 9}%`, height: 16, marginBottom: 10 }} />
      ))}
    </div>
  );
}

/** Kerangka kartu statistik (ringkasan/beranda). */
export function SkeletonStats({ count = 3 }: { count?: number }) {
  return (
    <div className="stat-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div className="stat" key={i}>
          <div className="skel skel-line" style={{ width: "45%", height: 26, marginBottom: 8 }} />
          <div className="skel skel-line" style={{ width: "80%" }} />
        </div>
      ))}
    </div>
  );
}

export const FIRST_LOAD_ERROR = "Gagal memuat data. Periksa koneksi internet Anda, lalu coba lagi.";

/**
 * Jalankan pemuatan awal halaman satu kali saat `ready` benar.
 * Kegagalan (termasuk timeout dari lapisan API) menjadi `error`
 * yang bisa dicoba ulang lewat `retry` — tidak ada lagi halaman
 * yang tertahan memuat tanpa kabar.
 */
export function useFirstLoad(run: () => Promise<void>, ready: boolean) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const runRef = useRef(run);
  runRef.current = run;
  const startedRef = useRef(false);

  const execute = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      await runRef.current();
    } catch {
      setError(FIRST_LOAD_ERROR);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ready && !startedRef.current) {
      startedRef.current = true;
      execute();
    }
  }, [ready, execute]);

  return { loading, error, retry: execute };
}

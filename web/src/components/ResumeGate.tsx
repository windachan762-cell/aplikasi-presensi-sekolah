"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchWithTimeout, refreshSessionOnce } from "@/lib/api";
import { estimateAccess, type EffectiveAccess, type Profile } from "@/lib/types";
import { LoadingScreen } from "./Loading";

/**
 * Gerbang halaman depan: sebelum menampilkan sambutan, periksa dulu
 * apakah perangkat ini masih punya sesi hidup (cookie refresh dari
 * "Ingat perangkat ini"). Bila ya → langsung masuk dasbor sesuai
 * akses akun, TANPA form login — inilah yang membuat aplikasi yang
 * ditutup lalu dibuka lagi tetap masuk. Bila tidak ada sesi, kartu
 * sambutan tampil seperti biasa.
 */
export default function ResumeGate() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const tried = useRef(false);

  useEffect(() => {
    if (tried.current) return;
    tried.current = true;
    (async () => {
      const outcome = await refreshSessionOnce();
      if (outcome.ok) {
        const me = await fetchWithTimeout("/api/auth/me", {
          credentials: "same-origin",
        }).catch(() => null);
        if (me && me.ok) {
          const data = (await me.json()) as { profile: Profile; access?: EffectiveAccess };
          const acc = data.access ?? estimateAccess(data.profile);
          // Akun dwi-peran: hormati mode tampilan terakhir yang dipilih
          // lewat switch (localStorage "presensi-mode"); bawaan Admin.
          let target = acc.isAdmin ? "/admin" : "/guru";
          if (acc.isAdmin && acc.canTeach) {
            try {
              if (window.localStorage.getItem("presensi-mode") === "guru") target = "/guru";
            } catch {
              /* abaikan */
            }
          }
          router.replace(target);
          return;
        }
      }
      setChecking(false);
    })();
  }, [router]);

  if (checking) return <LoadingScreen label="Memeriksa sesi" />;

  return (
    <div className="login-card" style={{ textAlign: "center" }}>
      <h2>Selamat Datang</h2>
      <p className="muted">
        Aplikasi resmi YPP Iqomatur Risalah Daringan untuk mencatat
        kehadiran mengajar guru SMP dan SMA. Guru mengisi presensi dengan
        foto bukti, admin memverifikasinya, dan gaji dihitung otomatis
        dari jumlah JP yang disetujui dalam rekap bulanan.
      </p>
      <p className="muted" style={{ fontSize: 13 }}>
        Masuk dengan akun Anda — dasbor guru atau admin terbuka otomatis
        sesuai akun.
      </p>
      <Link className="btn" href="/login" style={{ width: "100%" }}>
        Masuk ke Akun
      </Link>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { apiGet } from "@/lib/api";
import { labelRentang } from "@/lib/periode";
import type { Holiday } from "@/lib/types";

/**
 * LIBUR (fitur 2026-12-07) — sisi guru.
 * useLiburAktif mengambil libur yang sedang berlangsung HARI INI
 * (WIB) dari /api/libur: undefined = masih memuat, null = tidak ada
 * libur (normal), Holiday = sedang libur. Server tetap penjaga
 * utama (POST presensi ditolak); komponen ini hanya tampilan.
 */
export function useLiburAktif(): Holiday | null | undefined {
  const [aktif, setAktif] = useState<Holiday | null | undefined>(undefined);
  useEffect(() => {
    let hidup = true;
    apiGet<{ aktif: Holiday | null }>("/api/libur")
      .then((d) => {
        if (hidup) setAktif(d.aktif);
      })
      .catch(() => {
        if (hidup) setAktif(null);
      });
    return () => {
      hidup = false;
    };
  }, []);
  return aktif;
}

/**
 * Pengumuman libur menonjol: judul "Libur", rentang tanggal, dan
 * keterangan PERSIS tulisan admin. `untukForm` menambahkan
 * penjelasan bahwa formulir tidak tersedia selama libur.
 */
export default function LiburBanner({
  libur,
  untukForm = false,
}: {
  libur: Holiday;
  untukForm?: boolean;
}) {
  return (
    <div className="libur-banner" role="status">
      <h2>
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
        Libur
      </h2>
      <div className="libur-rentang">
        {labelRentang(libur.tanggal_mulai, libur.tanggal_selesai)}
      </div>
      <p className="libur-ket">{libur.keterangan}</p>
      {untukForm && (
        <p className="libur-note">
          Formulir presensi tidak tersedia selama masa libur. Sesi yang
          sudah berjalan tetap dapat diselesaikan dari Beranda atau
          Riwayat.
        </p>
      )}
    </div>
  );
}

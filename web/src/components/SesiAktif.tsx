"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { jamTitik } from "@/lib/selesai";
import type { Attendance } from "@/lib/types";

/**
 * Sesi AKTIF milik guru yang sedang login — pasangan UI dari penjaga
 * server "satu sesi aktif" di POST /api/attendance (aturan user
 * 6 Des malam). Definisi sama persis: status bukan 'tolak' dan
 * selesai_efektif null (belum ditandai selesai & akhir terencana
 * belum lewat — nilai selesai_efektif dihitung server di GET
 * /api/attendance). Dipakai form Presensi Mengajar & Piket untuk
 * menampilkan banner peringatan + menonaktifkan tombol Kirim;
 * penolakan sesungguhnya tetap dilakukan server (409).
 */
export function useSesiAktif(refreshKey = 0): Attendance | null {
  const [aktif, setAktif] = useState<Attendance | null>(null);
  useEffect(() => {
    let cancelled = false;
    apiGet<{ attendance: Attendance[] }>("/api/attendance")
      .then(({ attendance }) => {
        if (cancelled) return;
        setAktif(
          attendance.find((r) => r.status !== "tolak" && r.selesai_efektif === null) || null
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);
  return aktif;
}

/** Banner peringatan sesi aktif + tombol menuju detail sesinya. */
export function BannerSesiAktif({ sesi }: { sesi: Attendance }) {
  const mapel = sesi.mapel_label || (sesi.jenis === "piket" ? "Piket" : "Mengajar");
  return (
    <div
      className="notice"
      role="alert"
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 12,
        justifyContent: "space-between",
      }}
    >
      <span>
        Anda masih punya sesi yang belum selesai ({mapel} · sampai {jamTitik(sesi.end_time)}{" "}
        WIB). Selesaikan dulu sesi itu untuk presensi lagi.
      </span>
      <Link className="btn ghost small" href={`/guru/riwayat?sesi=${sesi.id}`}>
        Buka Sesi
      </Link>
    </div>
  );
}

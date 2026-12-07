"use client";
import { useState } from "react";

/**
 * Logo sekolah bersama — dipakai halaman depan, login, lupa sandi, dan
 * sidebar/topbar admin & guru. Sumbernya selalu /api/logo (logo aktif
 * yang bisa diganti admin dari panel, tanpa redeploy); bila route itu
 * gagal dimuat, jatuh kembali ke berkas bawaan /logo-sekolah.png.
 */
export default function Logo({
  size = 44,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  const [src, setSrc] = useState("/api/logo");
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      onError={() => {
        if (src !== "/logo-sekolah.png") setSrc("/logo-sekolah.png");
      }}
      alt="Logo SMP Cendekia Daringan — YPP Iqomatur Risalah"
      className={`app-logo ${className}`}
      style={{ width: size, height: size }}
      width={size}
      height={size}
    />
  );
}

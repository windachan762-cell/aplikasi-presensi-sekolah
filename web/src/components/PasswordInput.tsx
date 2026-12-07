"use client";
import { useState } from "react";

/**
 * Isian kata sandi bersama dengan tombol mata.
 * - Sandi tersembunyi (type=password): ikon MATA TERBUKA biasa.
 * - Sandi terlihat (type=text): ikon berubah menjadi MATA DICORET
 *   (eye-off — garis miring melintasi mata), gaya SVG garis yang sama.
 * aria-label tombol ikut berubah: "Tampilkan kata sandi" saat tersembunyi,
 * "Sembunyikan kata sandi" saat terlihat.
 */
export default function PasswordInput(
  props: React.InputHTMLAttributes<HTMLInputElement>,
) {
  const [show, setShow] = useState(false);
  return (
    <div className="pwd-wrap">
      <input {...props} type={show ? "text" : "password"} />
      <button
        type="button"
        className="pwd-eye"
        aria-label={show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
        aria-pressed={show}
        onClick={() => setShow((v) => !v)}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
          <circle cx="12" cy="12" r="3" />
          {show && <line x1="4" y1="4" x2="20" y2="20" />}
        </svg>
      </button>
    </div>
  );
}

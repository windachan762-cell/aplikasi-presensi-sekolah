"use client";
import { useEffect, useRef, useState } from "react";
import { NavIcon } from "./Shell";

/**
 * PRATINJAU FOTO BUKTI (lightbox) — SATU komponen bersama untuk admin
 * & guru (Verifikasi, Riwayat Guru admin, Riwayat guru), menggantikan
 * modal zoom lama yang terbukti bermasalah (hasil audit 2026-12-06):
 * tanpa tombol tutup, Escape tidak bekerja, latar masih bisa digulir,
 * tanpa indikator memuat, tanpa keadaan gagal, dan ketuk foto ikut
 * menutup. Di sini:
 * - lapisan gelap pekat menutup seluruh layar di atas segalanya;
 * - gambar tampil UTUH (contain) — batas vw/dvh dengan CADANGAN vh
 *   agar WebView lama yang belum mengenal dvh tetap membatasi ukuran;
 * - keterangan nama berkas standar foto di bawah gambar;
 * - tutup lewat tombol × (≥48px, aman dari notch), ketuk latar, atau
 *   Escape — ketuk gambar TIDAK menutup;
 * - ada indikator memuat dan pesan jujur bila gambar gagal dimuat
 *   (tombol tutup tetap berfungsi);
 * - gulir halaman belakang dikunci; fokus masuk ke tombol tutup saat
 *   terbuka dan kembali ke pemicu setelah tertutup.
 */
export function PhotoLightbox({
  src,
  fileName,
  alt,
  onClose,
}: {
  src: string;
  fileName: string;
  alt: string;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<"muat" | "siap" | "gagal">("muat");
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setStatus("muat");
  }, [src]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const prevFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
      if (prevFocus && typeof prevFocus.focus === "function") prevFocus.focus();
    };
  }, [onClose]);

  return (
    <div
      className="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="Pratinjau foto bukti"
      onClick={onClose}
    >
      <button
        ref={closeRef}
        type="button"
        className="lightbox-x"
        aria-label="Tutup pratinjau"
        onClick={onClose}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
      <figure className="lightbox-fig" onClick={(e) => e.stopPropagation()}>
        {status === "muat" && (
          <div className="lightbox-loading" role="status">
            <span className="lightbox-spinner" aria-hidden="true" />
            Memuat foto…
          </div>
        )}
        {status === "gagal" ? (
          <div className="lightbox-error">
            <span className="lightbox-error-ic"><NavIcon name="camera" size={30} /></span>
            <b>Foto tidak bisa dimuat.</b>
            <span>
              Berkas foto tidak dapat diambil dari server. Periksa koneksi
              internet Anda, lalu tutup pratinjau ini dan coba lagi.
            </span>
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={alt}
            className={status === "siap" ? "lightbox-img show" : "lightbox-img"}
            onLoad={() => setStatus("siap")}
            onError={() => setStatus("gagal")}
          />
        )}
        <figcaption className="lightbox-cap">{fileName}</figcaption>
      </figure>
    </div>
  );
}

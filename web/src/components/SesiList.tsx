"use client";
import { useState, type ReactNode } from "react";
import { NavIcon } from "./Shell";
import { PhotoLightbox } from "./PhotoLightbox";
import type { Attendance } from "@/lib/types";

/**
 * Pola DAFTAR BARIS + DETAIL untuk sesi presensi — dipakai Verifikasi
 * admin, Riwayat Guru admin, dan Riwayat sisi guru, mengikuti gaya
 * daftar baris Data Guru yang sudah live: baris bersih yang bisa
 * diketuk penuh (thumbnail foto kecil, judul tebal, meta redup, chip
 * label, tanggal menonjol + chevron di kanan) membuka DETAIL penuh
 * dalam halaman yang sama.
 */

export type FotoHilang = "terhapus" | "tidak-ada" | null;

export function fotoKeterangan(hilang: FotoHilang): string {
  return hilang === "terhapus"
    ? "Foto terhapus otomatis (lebih dari 60 hari)"
    : "Foto tidak tersedia";
}

/**
 * Satu baris sesi dalam daftar. photoUrl null → kotak placeholder.
 * Thumbnail foto adalah tombolnya sendiri: ketuk thumbnail membuka
 * PhotoLightbox bersama LANGSUNG dari daftar (berhenti di situ,
 * tidak ikut membuka detail); ketuk bagian baris lain membuka
 * detail. Foto placeholder/gagal muat tidak membuka lightbox.
 * Baris memakai div role=button agar tombol thumbnail sah bersarang
 * di dalamnya (tombol di dalam tombol tidak valid).
 */
export function SesiRow({
  photoUrl,
  fotoHilang,
  photoAlt,
  photoFileName,
  title,
  meta,
  chips,
  dateLabel,
  onOpen,
}: {
  photoUrl: string | null;
  fotoHilang?: FotoHilang;
  photoAlt: string;
  photoFileName?: string;
  title: string;
  meta: string;
  chips?: ReactNode;
  dateLabel: string;
  onOpen: () => void;
}) {
  const [gagal, setGagal] = useState(false);
  const [zoom, setZoom] = useState(false);
  const adaFoto = !!photoUrl && !gagal;
  return (
    <>
      <div
        className="sesi-row"
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen();
          }
        }}
        aria-label={`${title}, ${dateLabel}. Ketuk untuk rincian.`}
      >
        {adaFoto ? (
          <button
            type="button"
            className="sesi-thumb-btn"
            aria-label="Perbesar foto bukti"
            onClick={(e) => {
              e.stopPropagation();
              setZoom(true);
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="sesi-thumb"
              src={photoUrl}
              alt={photoAlt}
              loading="lazy"
              onError={() => setGagal(true)}
            />
          </button>
        ) : (
          <span className="sesi-thumb sesi-thumb-ph" aria-hidden="true">
            <NavIcon name="camera" size={22} />
          </span>
        )}
        <span className="sesi-main">
          <span className="sesi-title">{title}</span>
          <span className="sesi-meta">{meta}</span>
          {chips ? <span className="sesi-chips">{chips}</span> : null}
        </span>
        <span className="sesi-side">
          <span className="sesi-date">{dateLabel}</span>
          <span className="sesi-arrow" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
          </span>
        </span>
      </div>
      {zoom && photoUrl && (
        <PhotoLightbox
          src={photoUrl}
          fileName={photoFileName || photoAlt}
          alt={photoAlt}
          onClose={() => setZoom(false)}
        />
      )}
    </>
  );
}

/**
 * KEPALA detail sesi: judul tebal + subjudul di kiri, chip status/
 * label di kanan atas sejajar rapi (membungkus ke bawah judul di
 * layar sangat sempit). Dipakai ketiga permukaan detail.
 */
export function SesiHead({
  title,
  sub,
  chips,
}: {
  title: string;
  sub: string;
  chips?: ReactNode;
}) {
  return (
    <div className="detail-head">
      <div style={{ minWidth: 0 }}>
        <div className="att-name">{title}</div>
        <div className="att-sub">{sub}</div>
      </div>
      {chips ? <div className="detail-chips">{chips}</div> : null}
    </div>
  );
}

/**
 * KARTU INFO terstruktur detail sesi: baris label:nilai dua kolom
 * yang sejajar (label redup kecil lebar tetap di kiri, nilai semibold
 * di kanan kolomnya) dengan garis tipis antar baris — pengganti
 * pil-pil lepas (.chip-row) di tampilan detail lama.
 */
export function InfoCard({ children }: { children: ReactNode }) {
  return <div className="info-card">{children}</div>;
}

export function InfoRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="info-row">
      <span className="info-label">{label}</span>
      <span className="info-value">{children}</span>
    </div>
  );
}

/**
 * Blok ALASAN PENOLAKAN pada detail sesi yang ditolak: kutipan
 * merah muda berjudul "ALASAN PENOLAKAN" bila admin menulis alasan;
 * satu baris redup "Ditolak tanpa alasan tertulis." bila tidak —
 * agar guru tidak bertanya-tanya. Data lama: review_note dipakai
 * sebagai cadangan bila alasan_tolak belum terisi.
 */
export function AlasanTolak({
  sesi,
}: {
  sesi: Pick<Attendance, "status" | "alasan_tolak" | "review_note">;
}) {
  if (sesi.status !== "tolak") return null;
  const alasan = (sesi.alasan_tolak || sesi.review_note || "").trim();
  if (!alasan) {
    return <p className="tolak-tanpa-alasan">Ditolak tanpa alasan tertulis.</p>;
  }
  return (
    <blockquote className="alasan-quote tolak">
      <span className="alasan-label">Alasan penolakan</span>
      {alasan}
    </blockquote>
  );
}

/**
 * DETAIL satu sesi: tombol kembali, foto besar (ketuk → lightbox;
 * placeholder jujur bila foto tidak ada/gagal), lalu isi bebas dari
 * pemanggil (kepala, chip, info, aksi). Foto yang placeholder TIDAK
 * membuka pratinjau.
 */
export function SesiDetail({
  onBack,
  backLabel = "Kembali",
  photoUrl,
  fotoHilang,
  photoAlt,
  photoFileName,
  children,
}: {
  onBack: () => void;
  backLabel?: string;
  photoUrl: string | null;
  fotoHilang?: FotoHilang;
  photoAlt: string;
  photoFileName?: string;
  children: ReactNode;
}) {
  const [zoom, setZoom] = useState(false);
  const [gagal, setGagal] = useState(false);
  const adaFoto = !!photoUrl && !gagal;
  return (
    <div>
      <div className="actions" style={{ marginTop: 0, marginBottom: "var(--sp-3)" }}>
        <button type="button" className="btn ghost small" onClick={onBack}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          {backLabel}
        </button>
      </div>
      {adaFoto ? (
        <button
          type="button"
          className="sesi-detail-photo"
          onClick={() => setZoom(true)}
          aria-label="Perbesar foto bukti"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photoUrl} alt={photoAlt} onError={() => setGagal(true)} />
          <span className="sesi-detail-zoom">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /><path d="M11 8v6M8 11h6" /></svg>
            Ketuk untuk memperbesar
          </span>
        </button>
      ) : (
        <div className="sesi-detail-photo-ph">
          <span className="att-photo-ic"><NavIcon name="camera" size={26} /></span>
          {gagal && photoUrl ? "Foto tidak bisa dimuat dari server." : fotoKeterangan(fotoHilang ?? "tidak-ada")}
        </div>
      )}
      <div style={{ marginTop: "var(--sp-4)" }}>{children}</div>
      {zoom && photoUrl && (
        <PhotoLightbox
          src={photoUrl}
          fileName={photoFileName || "Foto bukti"}
          alt={photoAlt}
          onClose={() => setZoom(false)}
        />
      )}
    </div>
  );
}

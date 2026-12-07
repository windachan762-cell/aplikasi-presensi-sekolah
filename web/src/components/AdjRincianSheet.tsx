"use client";

import { useEffect } from "react";
import { rp } from "@/lib/format";

export interface AdjRincianEntri {
  label: string;
  amount: number;
}

/**
 * Lembar rincian penyesuaian (Bagian 1, fitur 2026-12-07): dibuka
 * saat baris agregat Bonus / Pengurangan Gaji diketuk di Honor guru,
 * Honor admin, atau Rekap. Isi = entri-entri pembentuk angka agregat
 * itu (label "Bonus — {alasan}" / "Pengurangan Gaji — {alasan}" dari
 * server) + subtotal yang harus cocok dengan agregatnya.
 */
export default function AdjRincianSheet({
  judul,
  subjudul,
  entries,
  kurang,
  total,
  onClose,
}: {
  judul: string;
  subjudul?: string;
  entries: AdjRincianEntri[];
  /** true untuk Pengurangan Gaji (nominal bertanda −). */
  kurang: boolean;
  total: number;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel" role="dialog" aria-modal="true" aria-label={judul}>
        <h2>{judul}</h2>
        {subjudul ? <p className="muted">{subjudul}</p> : null}
        <div className="adj-rincian-list">
          {entries.map((e, i) => (
            <div className="adj-rincian-row" key={i}>
              <span className="adj-rincian-label">{e.label}</span>
              <b className={kurang ? "neg" : "pos"}>
                {kurang ? "−" : "+"} {rp(e.amount)}
              </b>
            </div>
          ))}
        </div>
        <div className="adj-rincian-total">
          <span>Total</span>
          <b>
            {kurang ? "−" : ""} {rp(total)}
          </b>
        </div>
        <div className="sheet-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}

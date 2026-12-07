"use client";
import { jamTitik } from "@/lib/selesai";

/**
 * Pemilih jam buatan sendiri (dropdown) — BUKAN <input type="time">.
 *
 * Kenapa ada: kolom jam bawaan browser/WebView Android mengikuti
 * bahasa perangkat, sehingga di HP berbahasa Inggris tampil
 * "8:42 PM" (bug 2026-12-07). Dropdown ini selalu menampilkan
 * format 24 jam dengan titik ("20.00") di semua perangkat.
 *
 * Nilai yang dipertukarkan tetap string "HH:MM" seperti sebelumnya
 * — yang berubah hanya cara memilih dan menampilkannya.
 *
 * Pilihan dasar: setiap 5 menit (00:00–23:55). Bila nilai saat ini
 * bukan kelipatan 5 menit (mis. jam mulai terisi otomatis "20:42"
 * atau jam selesai hasil hitungan JP "21:12"), nilai itu disisipkan
 * pada posisi urut yang benar agar dropdown selalu menampilkan
 * nilai persis yang tersimpan.
 */
export default function TimeSelect({
  id,
  value,
  onChange,
  required,
  "aria-label": ariaLabel,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  "aria-label"?: string;
}) {
  const options: string[] = [];
  for (let m = 0; m < 24 * 60; m += 5) {
    const hh = String(Math.floor(m / 60)).padStart(2, "0");
    const mm = String(m % 60).padStart(2, "0");
    options.push(`${hh}:${mm}`);
  }
  if (value && !options.includes(value)) {
    const idx = options.findIndex((o) => o > value);
    if (idx === -1) options.push(value);
    else options.splice(idx, 0, value);
  }
  return (
    <select
      id={id}
      required={required}
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((o) => (
        <option key={o} value={o}>
          {jamTitik(o)}
        </option>
      ))}
    </select>
  );
}

"use client";
import type { ReactNode } from "react";
import { NavIcon } from "@/components/Shell";

/* Tiga statistik mini berjajar: ikon kecil di atas, angka BESAR tebal,
   label kecil jelas di bawahnya. Dipakai bersama oleh kartu gelap
   "Ringkasan mengajar Anda" (Panel Admin, dark) dan ringkasan
   Beranda Guru (terang) agar tampilannya konsisten.
   Di HP: dua statistik pertama berjajar 2 kolom, sorotan (highlight —
   estimasi honor) melebar satu baris penuh di bawahnya. */
export type StatTileItem = {
  icon: string;
  value: ReactNode;
  label: string;
  highlight?: boolean;
};

export default function StatTiles({
  items,
  dark = false,
}: {
  items: StatTileItem[];
  dark?: boolean;
}) {
  return (
    <div className={`mini-stats${dark ? " on-dark" : ""}`}>
      {items.map((it) => (
        <div key={it.label} className={`mini-stat${it.highlight ? " hl" : ""}`}>
          <span className="ic">
            <NavIcon name={it.icon} size={19} />
          </span>
          <div className="v">{it.value}</div>
          <div className="k">{it.label}</div>
        </div>
      ))}
    </div>
  );
}

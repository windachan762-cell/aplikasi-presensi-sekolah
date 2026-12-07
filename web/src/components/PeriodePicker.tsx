"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiGet } from "@/lib/api";
import { LoadError } from "./Loading";
import { NAMA_BULAN, tanggalPanjang } from "@/lib/format";
import { hariIniWIB } from "@/lib/selesai";
import {
  LABEL_STATUS_PERIODE,
  periodeDariKunci,
  periodeDuaMingguanDariMulai,
  selisihHari,
  statusPeriode,
  tambahHari,
  type ModeGajian,
  type PeriodeGajian,
  type StatusPeriode,
} from "@/lib/periode";

export interface PeriodeKonteks {
  mode: ModeGajian;
  anchor: string;
  /** Periode berjalan; null HANYA pada mode 2 Minggu bila periode
   *  pertama belum mulai (hari ini < jangkar). */
  aktif: PeriodeGajian | null;
  /** Periode gajian pertama — pilihan bawaan saat belum ada yang berjalan. */
  pertama: PeriodeGajian;
  daftar: PeriodeGajian[];
}

/** Kunci pilihan bawaan halaman: periode berjalan, atau periode
 *  pertama bila belum ada yang berjalan (mode 2 Minggu). */
export function kunciPeriodeBawaan(ctx: PeriodeKonteks): string {
  return (ctx.aktif ?? ctx.pertama).kunci;
}

/** Label mode gajian untuk teks antarmuka: "Per 2 Minggu" pada mode
 *  dua_mingguan, "Per Bulan" pada mode bulanan. Konteks belum termuat
 *  (null) memakai bunyi dua_mingguan — mode yang berjalan di produksi. */
export function labelModePeriode(ctx: PeriodeKonteks | null): string {
  return ctx?.mode === "bulanan" ? "Per Bulan" : "Per 2 Minggu";
}

/**
 * Pemberitahuan keadaan "periode gajian belum dimulai" (mode 2
 * Minggu, hari ini sebelum periode pertama). Ditempatkan halaman
 * Honor/Slip/Rekap di dekat pemilih periode; tidak tampil pada
 * keadaan lain. Bukan error — halaman tetap berfungsi dengan
 * periode pertama sebagai pilihan bawaan.
 */
export function PeriodeBelumMulaiNote({ ctx }: { ctx: PeriodeKonteks | null }) {
  if (!ctx || ctx.mode !== "dua_mingguan" || ctx.aktif) return null;
  return (
    <div className="notice" role="status">
      Periode gajian belum dimulai — periode pertama dimulai{" "}
      {tanggalPanjang(ctx.pertama.dari)}. Angka yang tampil adalah
      periode pertama itu; periode berikutnya akan muncul otomatis
      saat waktunya tiba.
    </div>
  );
}

/**
 * Konteks periode gajian dari server (/api/periode) — SATU sumber
 * untuk semua pemilih periode di klien (Honor, Slip, Rekap). Mode,
 * jangkar, periode pertama & periode berjalan berasal dari server;
 * daftar blok 2 minggu dibangkitkan klien dari jangkar memakai
 * penyelesai murni yang sama (lib/periode.ts), TERBATAS dari
 * periode pertama s.d. periode berjalan.
 */
export interface PeriodeKonteksState {
  ctx: PeriodeKonteks | null;
  /** true setelah 3 percobaan memuat /api/periode gagal semua —
   *  halaman WAJIB menampilkannya (LoadError + coba lagi), jangan
   *  membiarkan pemilih macet diam di "Memuat daftar periode…"
   *  (temuan audit 2026-12-07). */
  gagal: boolean;
  cobaLagi: () => void;
}

export function usePeriodeKonteksState(): PeriodeKonteksState {
  const [ctx, setCtx] = useState<PeriodeKonteks | null>(null);
  const [gagal, setGagal] = useState(false);
  const [sesi, setSesi] = useState(0);
  useEffect(() => {
    let hidup = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setGagal(false);
    const coba = (ke: number) => {
      apiGet<PeriodeKonteks>("/api/periode")
        .then((d) => {
          if (hidup) setCtx(d);
        })
        .catch(() => {
          if (!hidup) return;
          // Coba lagi otomatis 2x dengan jeda membesar (cold start /
          // jaringan lambat sesaat), baru menyatakan gagal.
          if (ke < 2) {
            timer = setTimeout(() => coba(ke + 1), 1200 * (ke + 1));
          } else {
            setGagal(true);
          }
        });
    };
    coba(0);
    return () => {
      hidup = false;
      if (timer) clearTimeout(timer);
    };
  }, [sesi]);
  const cobaLagi = useCallback(() => setSesi((s) => s + 1), []);
  return { ctx, gagal, cobaLagi };
}

export function usePeriodeKonteks(): PeriodeKonteks | null {
  return usePeriodeKonteksState().ctx;
}

/** Strip error standar saat konteks periode gagal dimuat total. */
export function PeriodeKonteksError({ state }: { state: PeriodeKonteksState }) {
  if (!state.gagal || state.ctx) return null;
  return (
    <LoadError
      message="Gagal memuat daftar periode gajian. Periksa koneksi internet Anda, lalu coba lagi."
      onRetry={state.cobaLagi}
    />
  );
}

/** Chip status periode: Arsip / Sedang Berjalan / Akan Datang. */
export function PeriodeStatusChip({
  periode,
}: {
  periode: Pick<PeriodeGajian, "dari" | "sampai">;
}) {
  const st: StatusPeriode = statusPeriode(
    periode as PeriodeGajian,
    hariIniWIB()
  );
  const kelas =
    st === "berjalan" ? "pill live" : st === "arsip" ? "pill done" : "pill pending";
  return <span className={kelas}>{LABEL_STATUS_PERIODE[st]}</span>;
}

/** Selesaikan kunci periode menjadi objek periode lewat penyelesai
 *  terpusat (berlaku untuk kunci berapa pun, bukan hanya yang ada
 *  di daftar server). */
export function periodeDariKonteks(
  ctx: PeriodeKonteks,
  kunci: string
): PeriodeGajian | null {
  return periodeDariKunci(ctx.mode, ctx.anchor, kunci);
}

/* ==================================================================
 * Pemilih mode 2 MINGGU: tombol pemicu + lembar daftar berkelompok
 * (Tahun → Bulan mulai) yang dibangkitkan dari jangkar saat itu juga.
 * DAFTAR TERBATAS (keputusan user 2026-12-07 15:01): hanya periode
 * pertama s.d. periode yang SEDANG BERJALAN — tidak ada periode
 * sebelum jangkar dan tidak ada periode masa depan; periode
 * berikutnya muncul sendiri otomatis saat waktunya tiba.
 * ================================================================== */
function indeksBlok(anchor: string, ymd: string): number {
  return Math.floor(selisihHari(anchor, ymd) / 14);
}

function blokKe(anchor: string, k: number): PeriodeGajian {
  const dari = tambahHari(anchor, k * 14);
  const p = periodeDuaMingguanDariMulai(anchor, dari);
  // dari selalu sejajar jangkar menurut konstruksi indeks (k ≥ 0).
  return p as PeriodeGajian;
}

function PemilihDuaMingguan({
  ctx,
  value,
  onChange,
  id,
}: {
  ctx: PeriodeKonteks;
  value: string;
  onChange: (kunci: string) => void;
  id?: string;
}) {
  const [terbuka, setTerbuka] = useState(false);
  const terpilih =
    periodeDariKunci("dua_mingguan", ctx.anchor, value) ||
    ctx.aktif ||
    ctx.pertama;
  const listRef = useRef<HTMLDivElement | null>(null);

  // Gulir ke baris terpilih begitu daftar tampil.
  useEffect(() => {
    if (!terbuka) return;
    const t = setTimeout(() => {
      const el = listRef.current?.querySelector<HTMLElement>(
        `[data-kunci="${terpilih.kunci}"]`
      );
      el?.scrollIntoView({ block: "center" });
    }, 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terbuka]);

  useEffect(() => {
    if (!terbuka) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTerbuka(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [terbuka]);

  // Daftar: blok ke-0 (periode pertama) s.d. blok yang memuat hari
  // ini. Hari ini sebelum jangkar → hanya periode pertama.
  const blok = useMemo(() => {
    const today = hariIniWIB();
    const kMax = today < ctx.anchor ? 0 : indeksBlok(ctx.anchor, today);
    const out: PeriodeGajian[] = [];
    for (let k = 0; k <= kMax; k++) out.push(blokKe(ctx.anchor, k));
    return out;
  }, [ctx.anchor]);

  // Kelompok: Tahun (dari tahun tanggal mulai) → Bulan mulai periode.
  const baris = useMemo(() => {
    type Node =
      | { tipe: "tahun"; tahun: number }
      | { tipe: "bulan"; label: string }
      | { tipe: "periode"; p: PeriodeGajian };
    const out: Node[] = [];
    let tahunLalu = -1;
    let bulanLalu = "";
    for (const p of blok) {
      const [y, m] = p.dari.split("-").map(Number);
      if (y !== tahunLalu) {
        out.push({ tipe: "tahun", tahun: y });
        tahunLalu = y;
        bulanLalu = "";
      }
      const labelBulan = `${NAMA_BULAN[m - 1]} ${y}`;
      if (labelBulan !== bulanLalu) {
        out.push({ tipe: "bulan", label: labelBulan });
        bulanLalu = labelBulan;
      }
      out.push({ tipe: "periode", p });
    }
    return out;
  }, [blok]);

  return (
    <>
      <button
        type="button"
        id={id}
        className="periode-trigger"
        aria-haspopup="dialog"
        aria-expanded={terbuka}
        onClick={() => setTerbuka(true)}
      >
        <span className="periode-trigger-label">{terpilih.label}</span>
        <PeriodeStatusChip periode={terpilih} />
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          style={{ flex: "none", color: "var(--muted)" }}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {terbuka && (
        <div
          className="sheet-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTerbuka(false);
          }}
        >
          <div
            className="sheet-panel periode-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Pilih periode per 2 minggu"
          >
            <div className="periode-sheet-head">
              <div style={{ minWidth: 0 }}>
                <h2>Pilih Periode Per 2 Minggu</h2>
                <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                  Periode pertama dimulai{" "}
                  <b>{tanggalPanjang(ctx.anchor)}</b> — daftar berhenti
                  pada periode yang sedang berjalan; periode berikutnya
                  muncul otomatis saat waktunya tiba.
                </p>
              </div>
              <button
                type="button"
                className="btn ghost small"
                onClick={() => setTerbuka(false)}
              >
                Tutup
              </button>
            </div>
            <div className="periode-list" ref={listRef}>
              {baris.map((n, i) => {
                if (n.tipe === "tahun") {
                  return (
                    <div key={`t${n.tahun}`} className="periode-year">
                      {n.tahun}
                    </div>
                  );
                }
                if (n.tipe === "bulan") {
                  return (
                    <div key={`b${n.label}-${i}`} className="periode-month">
                      {n.label}
                    </div>
                  );
                }
                const p = n.p;
                const dipilih = p.kunci === terpilih.kunci;
                return (
                  <button
                    key={p.kunci}
                    type="button"
                    data-kunci={p.kunci}
                    className={`periode-row${dipilih ? " selected" : ""}`}
                    aria-pressed={dipilih}
                    onClick={() => {
                      onChange(p.kunci);
                      setTerbuka(false);
                    }}
                  >
                    <span className="periode-row-main">
                      <span className="periode-row-label">{p.label}</span>
                      <span className="periode-row-sub">14 hari</span>
                    </span>
                    <PeriodeStatusChip periode={p} />
                    {dipilih && (
                      <svg
                        width="20"
                        height="20"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        className="periode-check"
                      >
                        <path d="m4.5 12.5 5 5 10-11" />
                      </svg>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Pemilih periode gajian:
 * - Mode 2 Minggu → tombol + lembar daftar berkelompok (komponen di
 *   atas) dengan chip status tiap periode.
 * - Mode Bulanan → <select> bulan seperti sebelumnya (label bersih
 *   tanpa "(berjalan)") + chip status periode terpilih di bawahnya.
 */
export default function PeriodePicker({
  ctx,
  value,
  onChange,
  id,
}: {
  ctx: PeriodeKonteks;
  /** Kunci periode terpilih. */
  value: string;
  onChange: (kunci: string) => void;
  id?: string;
}) {
  if (ctx.mode === "dua_mingguan") {
    return (
      <PemilihDuaMingguan ctx={ctx} value={value} onChange={onChange} id={id} />
    );
  }
  // Mode Bulanan selalu punya periode aktif (aktif tidak null).
  const aktif = ctx.aktif ?? ctx.pertama;
  const terpilih =
    ctx.daftar.find((p) => p.kunci === value) ||
    (value === aktif.kunci ? aktif : null);
  return (
    <>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Periode per bulan"
      >
        {ctx.daftar.map((p) => (
          <option key={p.kunci} value={p.kunci}>
            {p.label}
          </option>
        ))}
      </select>
      {terpilih ? (
        <div className="periode-chip-line">
          <PeriodeStatusChip periode={terpilih} />
        </div>
      ) : value ? (
        <div className="periode-chip-line">
          <PeriodeStatusChip
            periode={
              value < aktif.kunci
                ? { dari: value, sampai: aktif.dari }
                : { dari: value, sampai: value }
            }
          />
        </div>
      ) : null}
    </>
  );
}

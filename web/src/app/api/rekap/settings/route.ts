import { NextRequest, NextResponse } from "next/server";
import { err, requireAdmin } from "@/lib/api-server";
import { validateRecapCal } from "@/lib/rekap-cal";
import {
  deleteRecapCal,
  loadRecapCal,
  saveRecapCal,
} from "@/lib/rekap-cal-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Pengaturan kalender rekap per bulan (admin saja):
 * jumlah hari (kolom tanggal) + daftar tanggal diblok merah.
 * Tersimpan di settings kunci `rekap_cal:YYYY-MM`; tanpa baris =
 * bawaan kalender (hari sebenarnya + Minggu merah).
 */

function parsePeriod(sp: URLSearchParams): { year: number; monthIdx0: number } | null {
  const year = Number(sp.get("year"));
  const month = Number(sp.get("month"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  return { year, monthIdx0: month - 1 };
}

function payload(year: number, monthIdx0: number, loaded: Awaited<ReturnType<typeof loadRecapCal>>) {
  return {
    period: `${year}-${String(monthIdx0 + 1).padStart(2, "0")}`,
    days_in_month: loaded.cal.days,
    red_dates: loaded.cal.red,
    is_custom: loaded.isCustom,
    defaults: {
      days_in_month: loaded.defaults.days,
      red_dates: loaded.defaults.red,
    },
  };
}

export async function GET(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const p = parsePeriod(req.nextUrl.searchParams);
  if (!p) return err("Parameter year & month tidak valid.");
  const loaded = await loadRecapCal(p.year, p.monthIdx0);
  return NextResponse.json(payload(p.year, p.monthIdx0, loaded));
}

export async function PUT(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const year = Number(b.year);
  const month = Number(b.month);
  if (!Number.isInteger(year) || year < 2000 || year > 2100)
    return err("Tahun tidak valid.");
  if (!Number.isInteger(month) || month < 1 || month > 12)
    return err("Bulan tidak valid.");
  const v = validateRecapCal({ days: b.days_in_month, red: b.red_dates });
  if ("error" in v) return err(v.error);
  await saveRecapCal(year, month - 1, v.value);
  const loaded = await loadRecapCal(year, month - 1);
  return NextResponse.json(payload(year, month - 1, loaded));
}

/** Kembalikan bulan ke bawaan kalender (hapus pengaturan khusus). */
export async function DELETE(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const p = parsePeriod(req.nextUrl.searchParams);
  if (!p) return err("Parameter year & month tidak valid.");
  await deleteRecapCal(p.year, p.monthIdx0);
  const loaded = await loadRecapCal(p.year, p.monthIdx0);
  return NextResponse.json(payload(p.year, p.monthIdx0, loaded));
}

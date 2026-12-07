import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-server";
import { konteksPeriode } from "@/lib/periode-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Konteks periode gajian untuk pemilih di semua halaman (Honor,
 * Slip, Rekap): mode aktif, jangkar efektif, periode berjalan, dan
 * daftar periode dari PENYELESAI TERPUSAT (lib/periode.ts) — klien
 * tidak menurunkan logika periode sendiri. Boleh dibaca semua user
 * yang masuk; PENGELOLAAN mode hanya lewat /api/admin/mode-gajian.
 */
export async function GET() {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const k = await konteksPeriode();
  return NextResponse.json({
    mode: k.state.mode,
    siklusMulai: k.state.siklusMulaiTersimpan || null,
    anchor: k.state.anchor,
    aktif: k.aktif,
    pertama: k.pertama,
    daftar: k.daftar,
  });
}

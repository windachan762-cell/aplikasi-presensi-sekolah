import { NextRequest, NextResponse } from "next/server";
import { requireTeach, err } from "@/lib/api-server";
import { buildSlipData, namaBerkasSlip, type SlipMode } from "@/lib/slip-server";
import { buatPdfSlip } from "@/lib/slip-pdf";
import { periodeDariParams } from "@/lib/periode-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * SLIP GAJI MILIK GURU SENDIRI (unduh & pratinjau PDF) — cakupan
 * DIPAKSA ke data guru pemanggil (access.teacherId dari sesi).
 * Parameter teacher_id dari klien SENGAJA diabaikan sepenuhnya:
 * slip yang keluar selalu milik pemanggil, tidak pernah milik guru
 * lain. Parameter periode sama dengan versi admin: mode=harian|
 * bulanan|periode, tanggal=yyyy-mm-dd, bulan=1–12 & tahun,
 * periode=<kunci> penyelesai terpusat.
 */
export async function GET(req: NextRequest) {
  const r = await requireTeach();
  if ("res" in r) return r.res;
  const teacherId = r.access.teacherId;
  if (!teacherId) {
    return err("Akun ini tidak tertaut ke data guru.", 403);
  }
  const sp = req.nextUrl.searchParams;
  const modeRaw = sp.get("mode");
  // Mode sah: harian | bulanan | periode. Tanpa mode = bawaan
  // "bulanan" (terdokumentasi). Mode TAK dikenal ditolak 400 —
  // jatuh diam-diam ke bulanan menyembunyikan kesalahan klien
  // (temuan audit 2026-12-07). "bulanan" adalah slip bulan kalender
  // yang sah di KEDUA mode gajian.
  if (modeRaw !== null && modeRaw !== "harian" && modeRaw !== "bulanan" && modeRaw !== "periode") {
    return err("Mode slip tidak dikenal (harian|bulanan|periode).", 400);
  }
  const mode = (modeRaw === "harian" ? "harian" : modeRaw === "periode" ? "periode" : "bulanan") as SlipMode;
  let periode;
  if (mode === "periode") {
    const resolved = await periodeDariParams(sp);
    if (!resolved) return err("Periode tidak valid.", 400);
    periode = resolved.periode;
  }
  const slip = await buildSlipData({
    teacherId,
    mode,
    tanggal: sp.get("tanggal") || undefined,
    bulan: Number(sp.get("bulan")) || undefined,
    tahun: Number(sp.get("tahun")) || undefined,
    periode,
  });
  if (!slip) return err("Periode tidak valid.", 404);
  const pdf = await buatPdfSlip(slip);
  const nama = namaBerkasSlip(slip);
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${nama}"; filename*=UTF-8''${encodeURIComponent(nama)}`,
      "Cache-Control": "private, no-store",
    },
  });
}

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, err } from "@/lib/api-server";
import { buildSlipData, namaBerkasSlip, type SlipMode } from "@/lib/slip-server";
import { buatPdfSlip } from "@/lib/slip-pdf";
import { periodeDariParams } from "@/lib/periode-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Unduh SLIP GAJI sebagai berkas PDF sungguhan (dibangkitkan server
 * dengan pdfkit — bukan cetak browser). Parameter sama dengan
 * /api/admin/slip: teacher_id, mode (harian|bulanan|periode),
 * tanggal / bulan & tahun / periode=<kunci>.
 */
export async function GET(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const sp = req.nextUrl.searchParams;
  const teacherId = sp.get("teacher_id") || "";
  if (!teacherId) return err("Parameter teacher_id wajib ada.");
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
  if (!slip) return err("Guru tidak ditemukan atau periode tidak valid.", 404);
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

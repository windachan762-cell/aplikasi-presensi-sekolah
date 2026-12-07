import { NextRequest, NextResponse } from "next/server";
import { err, requireUser } from "@/lib/api-server";
import { readJadwalPdf } from "@/lib/blob";
import { getJadwalRow } from "@/lib/jadwal-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Sajikan isi PDF jadwal pelajaran [id] — HANYA lewat route ini:
 * wajib masuk (guru maupun admin). Berkas diambil server dari Vercel
 * Blob privat; pathname penyimpanan tidak pernah terekspos ke
 * browser. Pola yang sama dengan /api/foto/[id].
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const row = await getJadwalRow(params.id);
  if (!row) return err("Jadwal tidak ditemukan.", 404);
  const berkas = await readJadwalPdf(row.blob_path);
  if (!berkas) return err("Berkas jadwal tidak bisa dibaca.", 404);
  const base = (row.nama_file || "jadwal-pelajaran.pdf").replace(/"/g, "");
  return new NextResponse(berkas.data as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Cache-Control": "private, max-age=300",
      "Content-Disposition": `inline; filename="${base}"; filename*=UTF-8''${encodeURIComponent(base)}`,
    },
  });
}

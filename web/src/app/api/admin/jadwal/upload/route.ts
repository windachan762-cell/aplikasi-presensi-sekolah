import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { requireAdmin } from "@/lib/api-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Token unggah LANGSUNG browser → Vercel Blob untuk PDF jadwal
 * pelajaran. Berkas besar tidak lewat server sama sekali (batas isi
 * permintaan fungsi serverless 4,5 MB tidak berlaku): route ini
 * hanya menerbitkan token berjangka pendek lewat handleUpload.
 * Pemeriksaan ADMIN berjalan di dalam onBeforeGenerateToken — token
 * hanya terbit untuk admin yang sedang masuk, tujuan unggahan wajib
 * 'jadwal/*.pdf', tipe wajib PDF, ukuran maks 15 MB.
 * Pendaftaran baris jadwal dilakukan klien sesudah unggahan selesai
 * lewat POST /api/admin/jadwal (onUploadCompleted sengaja no-op).
 */
export async function POST(req: Request): Promise<NextResponse> {
  const body = (await req.json().catch(() => null)) as HandleUploadBody | null;
  if (!body) {
    return NextResponse.json(
      { error: "Isi permintaan unggahan tidak valid." },
      { status: 400 }
    );
  }
  try {
    const jsonResponse = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        const r = await requireAdmin();
        if ("res" in r) {
          throw new Error("Hanya admin yang boleh mengunggah jadwal pelajaran.");
        }
        if (!pathname.startsWith("jadwal/") || !pathname.toLowerCase().endsWith(".pdf")) {
          throw new Error("Tujuan unggahan jadwal tidak valid.");
        }
        return {
          allowedContentTypes: ["application/pdf"],
          maximumSizeInBytes: 15 * 1024 * 1024, // 15 MB
          addRandomSuffix: false,
        };
      },
      onUploadCompleted: async () => {
        /* Pendaftaran metadata dilakukan klien lewat POST /api/admin/jadwal. */
      },
    });
    return NextResponse.json(jsonResponse);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Unggahan jadwal gagal." },
      { status: 400 }
    );
  }
}

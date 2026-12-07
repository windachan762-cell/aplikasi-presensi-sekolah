import { NextResponse } from "next/server";
import { requireUser, err } from "@/lib/api-server";
import { ambilTtdUser } from "@/lib/ttd-server";
import { readSignature } from "@/lib/blob";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Pratinjau gambar TTD — HANYA untuk pemiliknya: berkas selalu diambil
 * dari kolom ttd_path akun pemanggil (sesi), tidak ada parameter id,
 * jadi gambar TTD orang lain tidak bisa diminta lewat route ini.
 * Penyematan TTD ke PDF dokumen dilakukan server-side langsung dari
 * penyimpanan (lib/ttd-server.ts), bukan lewat route ini.
 */
export async function GET() {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const ttd = await ambilTtdUser(r.user.id);
  if (!ttd) return err("Anda belum punya TTD tersimpan.", 404);
  const berkas = await readSignature(ttd.path);
  if (!berkas) return err("Berkas TTD tidak ditemukan.", 404);
  return new NextResponse(berkas.data as unknown as BodyInit, {
    headers: {
      "Content-Type": berkas.contentType,
      "Cache-Control": "private, no-store",
    },
  });
}

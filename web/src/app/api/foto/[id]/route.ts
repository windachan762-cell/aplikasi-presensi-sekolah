import { NextRequest, NextResponse } from "next/server";
import { requireUser, err } from "@/lib/api-server";
import { readPhoto } from "@/lib/blob";
import { queryOne } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Sajikan foto bukti absensi [id absensi] — HANYA lewat route ini:
 * wajib masuk, dan hanya guru pemilik absensi atau admin yang boleh.
 * Foto diambil server dari Vercel Blob privat / penyimpanan lokal;
 * URL/pathname penyimpanan tidak pernah terekspos ke browser.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const att = await queryOne("SELECT teacher_id, photo_url FROM attendance WHERE id = ?", [
    params.id,
  ]);
  if (!att) return err("Foto tidak ditemukan.", 404);
  if (!r.access.isAdmin && String(att.teacher_id) !== r.access.teacherId) {
    return err("Tidak boleh melihat foto guru lain.", 403);
  }
  if (!att.photo_url) {
    return err("Foto sudah dihapus otomatis karena lewat 60 hari. Data presensinya tetap tersimpan.", 404);
  }
  const photo = await readPhoto(String(att.photo_url));
  if (!photo) return err("Berkas foto tidak bisa dibaca.", 404);
  // Nama berkas yang dilihat admin/guru saat membuka atau mengunduh foto
  // = nama simpanan (pola baru "Bukti Presensi {Nama} {tanggal} {jam}.jpg";
  // foto lama tetap memakai nama pola lamanya dan tetap bisa dibuka).
  const base =
    String(att.photo_url).replace(/^local:/, "").split("/").pop() || "foto-bukti.jpg";
  return new NextResponse(photo.data as unknown as BodyInit, {
    headers: {
      "Content-Type": photo.contentType,
      "Cache-Control": "private, max-age=300",
      "Content-Disposition": `inline; filename="${base.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(base)}`,
    },
  });
}

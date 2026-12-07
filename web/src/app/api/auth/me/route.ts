import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-server";
import { ensureOwner } from "@/lib/owner-server";
import { teacherPositionNames } from "@/lib/positions-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Profil user yang sedang masuk + akses efektif terdeteksi otomatis.
 * `isOwner` menandai pemanggil sebagai pemilik sistem (hanya dia yang
 * boleh mengelola peran admin) agar UI menyesuaikan diri — penegakan
 * sesungguhnya tetap di server pada setiap endpoint tulis. */
export async function GET() {
  // Pastikan kolom + backfill pemilik berjalan lebih dulu agar profil
  // yang dibaca sesudahnya sudah memuat penanda is_owner yang benar.
  const ownerId = await ensureOwner().catch(() => null);
  const r = await requireUser();
  if ("res" in r) return r.res;
  const isOwner = !!ownerId && r.user.id === ownerId;
  // Jabatan akun yang sedang masuk (dari teacher_positions milik data
  // gurunya) untuk pil jabatan di blok identitas atas. Kegagalan baca
  // tidak boleh menggagalkan /me — jabatan cukup kosong.
  const positions = await teacherPositionNames(r.access.teacherId).catch(
    () => [] as string[]
  );
  return NextResponse.json({
    profile: { ...r.user, is_owner: isOwner, positions },
    access: r.access,
    isOwner,
  });
}

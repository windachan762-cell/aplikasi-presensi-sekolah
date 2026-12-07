import { NextRequest, NextResponse } from "next/server";
import { err, requireAdmin } from "@/lib/api-server";
import {
  attendancePhotoUrls,
  purgeAttendance,
  purgeReset,
  verifyAdminPassword,
} from "@/lib/data-server";
import { ensureOwner } from "@/lib/owner-server";
import { deletePhoto } from "@/lib/blob";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Frasa konfirmasi persis per cakupan — diverifikasi ulang di server. */
const PHRASES: Record<string, string> = {
  presensi: "HAPUS PRESENSI",
  reset: "RESET TOTAL",
};

/**
 * HAPUS DATA (khusus admin), dua cakupan:
 * - "presensi": hapus seluruh baris attendance + berkas foto buktinya
 *   (best-effort); guru, mapel, akun, pengaturan, dan sesi utuh.
 * - "reset": reset total — presensi, penugasan, katalog mapel, data
 *   guru, pengajuan ganti sandi, penyesuaian, dan semua akun SELAIN
 *   admin yang login (dipertahankan, tautan gurunya dikosongkan);
 *   settings dipertahankan; semua sesi dicabut.
 * Pengaman server: peran admin + frasa persis + kata sandi sendiri
 * (bcrypt). Ketidakcocokan apa pun → 4xx tanpa perubahan.
 */
export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;

  const body = (await req.json().catch(() => null)) as {
    scope?: unknown;
    phrase?: unknown;
    password?: unknown;
  } | null;
  if (!body) return err("Isi permintaan tidak terbaca.", 400);

  const scope = typeof body.scope === "string" ? body.scope : "";
  const expectedPhrase = PHRASES[scope];
  if (!expectedPhrase) return err("Cakupan penghapusan tidak dikenal.", 400);

  const phrase = typeof body.phrase === "string" ? body.phrase.trim() : "";
  if (phrase !== expectedPhrase)
    return err(`Frasa konfirmasi harus persis "${expectedPhrase}". Tidak ada data yang dihapus.`, 400);

  const password = typeof body.password === "string" ? body.password : "";
  if (!password) return err("Kata sandi wajib diisi untuk menghapus data.", 400);
  if (!(await verifyAdminPassword(r.user.id, password)))
    return err("Kata sandi salah. Tidak ada data yang dihapus.", 403);

  // Foto dikumpulkan SEBELUM barisnya terhapus; penghapusan berkas
  // bersifat best-effort (kegagalan blob tidak menggagalkan operasi,
  // jumlahnya dilaporkan apa adanya).
  const photos = await attendancePhotoUrls();
  let photosDeleted = 0;
  const deletePhotos = async () => {
    for (const url of photos) {
      if (await deletePhoto(url)) photosDeleted++;
    }
  };

  if (scope === "presensi") {
    const attendance = await purgeAttendance();
    await deletePhotos();
    return NextResponse.json({
      ok: true,
      scope,
      deleted: { attendance },
      photosDeleted,
      photosFailed: photos.length - photosDeleted,
    });
  }

  // Akun pemilik ikut dipertahankan pada reset total bila pelaku
  // bukan pemilik (aturan kepemilikan: admin lain tidak boleh
  // menghapus akun pemilik lewat jalur mana pun).
  const ownerId = await ensureOwner().catch(() => null);
  const counts = await purgeReset(
    r.user.id,
    ownerId && ownerId !== r.user.id ? [ownerId] : []
  );
  await deletePhotos();
  return NextResponse.json({
    ok: true,
    scope,
    deleted: counts,
    photosDeleted,
    photosFailed: photos.length - photosDeleted,
  });
}

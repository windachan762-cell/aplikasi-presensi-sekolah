import { NextRequest, NextResponse } from "next/server";
import { requireUser, err } from "@/lib/api-server";
import { daftarToken, hapusToken, tokenUntukUser } from "@/lib/notifikasi-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Pendaftaran TOKEN PERANGKAT untuk notifikasi push (FCM).
 *
 * Dipanggil oleh jembatan APK (komponen PushBridge): APK Android
 * memperoleh token FCM dari Firebase SDK di sisi natif, lalu
 * menyerahkannya ke aplikasi web lewat window.PresensiNative /
 * CustomEvent 'presensi-token'. Token disimpan per pengguna yang
 * sedang masuk; peran penerima diselesaikan server dari tabel
 * users saat pengiriman, kolom peran di sini hanya catatan konteks
 * (admin yang juga mengajar tercatat 'admin').
 *
 * POST   { token } — daftarkan/perbarui token perangkat ini.
 * DELETE { token } — cabut token (dipakai saat keluar akun).
 */
export async function POST(req: NextRequest) {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const token = typeof b.token === "string" ? b.token.trim() : "";
  if (!token) return err("Token perangkat wajib ada.");
  if (token.length > 4096) return err("Token perangkat tidak valid.");
  await daftarToken(r.user.id, r.access.isAdmin ? "admin" : "guru", token);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const token = typeof b.token === "string" ? b.token.trim() : "";
  if (!token) return err("Token perangkat wajib ada.");
  // Hanya cabut token milik pengguna ini sendiri.
  const milik = await tokenUntukUser(r.user.id);
  if (milik.some((t) => t.token === token)) {
    await hapusToken(token);
  }
  return NextResponse.json({ ok: true });
}

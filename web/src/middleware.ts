import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_COOKIE, REFRESH_COOKIE, verifyToken } from "@/lib/auth-token";

/**
 * Penjaga rute /admin & /guru — berdasarkan AKSES EFEKTIF yang terdeteksi
 * otomatis dari data akun, bukan pilihan peran manual:
 * - Klaim `adm`/`tch` di access cookie (JWT HS256, 15 mnt) dihitung server
 *   saat sesi dibuat/diperbarui (lib/auth-server getEffectiveAccess):
 *   adm = akun admin; tch = akun tertaut ke data guru.
 *   /admin/** butuh adm; /guru/** butuh tch. Admin yang tertaut guru
 *   otomatis lolos keduanya.
 * - Token lama tanpa klaim adm/tch (maks. 15 mnt sejak deploy) diestimasi
 *   dari role warisan: admin/admin_guru → adm; guru/admin_guru → tch.
 * - Access kedaluwarsa tapi refresh cookie (30 hari, perangkat
 *   terpercaya) masih ada → dibiarkan lewat; halaman memperbarui access
 *   lewat /api/auth/refresh (klaim dihitung ulang dari data terbaru).
 *   Route API selalu memeriksa sesi + akses efektif sendiri.
 * - Tanpa cookie sama sekali → diarahkan ke /login.
 */
export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const access = request.cookies.get(ACCESS_COOKIE)?.value;
  const refresh = request.cookies.get(REFRESH_COOKIE)?.value;

  if (!access && !refresh) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (access) {
    const payload = await verifyToken(access);
    if (payload && payload.purpose === "access") {
      const role = payload.role || "";
      const isAdmin =
        payload.adm !== undefined ? payload.adm : role === "admin" || role === "admin_guru";
      const canTeach =
        payload.tch !== undefined ? payload.tch : role === "guru" || role === "admin_guru";
      if (path.startsWith("/admin") && !isAdmin) {
        const url = request.nextUrl.clone();
        url.pathname = canTeach ? "/guru" : "/login";
        return NextResponse.redirect(url);
      }
      if (path.startsWith("/guru") && !canTeach) {
        const url = request.nextUrl.clone();
        url.pathname = isAdmin ? "/admin" : "/login";
        return NextResponse.redirect(url);
      }
    }
    // Access tidak sah/kedaluwarsa: refresh cookie (bila ada) menangani
    // pembaruan di sisi halaman; route API tetap menolak bila sesi mati.
  }
  return NextResponse.next({ request });
}

export const config = {
  matcher: ["/admin/:path*", "/guru/:path*"],
};

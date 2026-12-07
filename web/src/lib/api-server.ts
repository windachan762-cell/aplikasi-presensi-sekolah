import { NextResponse } from "next/server";
import { isDbConfigured } from "./db";
import { currentUser, getEffectiveAccess } from "./auth-server";
import type { EffectiveAccess, Profile } from "./types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function notConfigured() {
  return NextResponse.json(
    { error: "Database Turso belum dikonfigurasi (isi TURSO_DATABASE_URL).", code: "not-configured" },
    { status: 503 }
  );
}

export function guardConfigured(): NextResponse | null {
  return isDbConfigured ? null : notConfigured();
}

export async function requireUser(): Promise<
  { user: Profile; access: EffectiveAccess } | { res: NextResponse }
> {
  const blocked = guardConfigured();
  if (blocked) return { res: blocked };
  const user = await currentUser();
  if (!user)
    return {
      res: NextResponse.json({ error: "Belum masuk." }, { status: 401 }),
    };
  // Akses efektif selalu dihitung segar dari data akun (deteksi otomatis).
  const access = await getEffectiveAccess(user);
  return { user, access };
}

export async function requireAdmin(): Promise<
  { user: Profile; access: EffectiveAccess } | { res: NextResponse }
> {
  const r = await requireUser();
  if ("res" in r) return r;
  if (!r.access.isAdmin)
    return {
      res: NextResponse.json({ error: "Hanya admin." }, { status: 403 }),
    };
  return r;
}

/** Hanya akun yang tertaut ke data guru (terdeteksi bisa mengajar). */
export async function requireTeach(): Promise<
  { user: Profile; access: EffectiveAccess } | { res: NextResponse }
> {
  const r = await requireUser();
  if ("res" in r) return r;
  if (!r.access.canTeach)
    return {
      res: NextResponse.json(
        {
          error:
            "Akun ini tidak tertaut ke data guru, jadi tidak bisa presensi mengajar. Minta admin menautkan akun ini ke data guru.",
        },
        { status: 403 }
      ),
    };
  return r;
}

export const err = (msg: string, status = 400) =>
  NextResponse.json({ error: msg }, { status });

/**
 * Penjaga target aksi berbahaya (hapus permanen / nonaktifkan guru):
 * admin tidak boleh mengutak-atik baris akunnya sendiri, maupun baris
 * data guru yang tertaut ke akunnya sendiri — keduanya bisa mengunci
 * admin keluar dari sistem. Mengembalikan pesan error atau null.
 */
export function selfTargetError(
  me: { userId: string; teacherId: string | null },
  targetId: string
): string | null {
  if (targetId === me.userId)
    return "Anda tidak bisa menghapus atau menonaktifkan akun Anda sendiri.";
  if (me.teacherId && targetId === me.teacherId)
    return "Anda tidak bisa menghapus atau menonaktifkan data guru yang tertaut ke akun Anda sendiri.";
  return null;
}

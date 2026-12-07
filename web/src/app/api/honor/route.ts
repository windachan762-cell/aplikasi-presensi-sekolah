import { NextRequest, NextResponse } from "next/server";
import { requireUser, err } from "@/lib/api-server";
import { computeHonorServer } from "@/lib/honor-server";
import { periodeDariParams } from "@/lib/periode-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Slip honor 1 guru 1 PERIODE GAJIAN, berdasarkan akses efektif:
 * akun yang bisa mengajar (tertaut data guru — termasuk admin yang
 * mengajar) melihat slip pribadinya; admin boleh melihat guru mana
 * pun (?teacher_id=). Admin tanpa tautan guru wajib menyebut
 * teacher_id. Periode dari penyelesai terpusat: ?periode=<kunci>
 * ("yyyy-mm" mode Bulanan / tanggal mulai blok mode 2 Minggu);
 * parameter lama ?year=&month= tetap diterima sebagai bulan itu;
 * tanpa keduanya dipakai periode gajian berjalan.
 */
export async function GET(req: NextRequest) {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const sp = req.nextUrl.searchParams;
  let teacherId = r.access.teacherId;
  const asked = sp.get("teacher_id");
  if (asked && asked !== teacherId) {
    if (!r.access.isAdmin) return err("Tidak boleh melihat honor guru lain.", 403);
    teacherId = asked;
  }
  if (!teacherId) {
    return err(
      "Akun ini tidak tertaut ke data guru — sebutkan teacher_id guru yang ingin dilihat.",
      403
    );
  }
  const resolved = await periodeDariParams(sp);
  if (!resolved) return err("Periode tidak valid.", 400);
  const summary = await computeHonorServer(teacherId, resolved.periode);
  return NextResponse.json({
    ...summary,
    periode: resolved.periode,
    modeGajian: resolved.state.mode,
    // Mode 2 Minggu & periode pertama belum mulai: angka ini milik
    // periode pertama (bawaan server) — halaman menampilkannya
    // dengan pemberitahuan "belum dimulai", bukan sebagai error.
    belumMulai: resolved.belumMulai,
  });
}

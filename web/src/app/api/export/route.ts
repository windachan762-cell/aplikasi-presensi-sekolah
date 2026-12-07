import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-server";
import { buildRekapWorkbook, type RekapTeacher } from "@/lib/rekapExcel";
import { hariIniWIB, jpEfektif } from "@/lib/selesai";
import { ensureSelesaiColumns } from "@/lib/selesai-server";
import { ensurePiketColumns } from "@/lib/piket-server";
import { ensureAdjustmentKinds } from "@/lib/adjustments-server";
import { loadSettings } from "@/lib/honor-server";
import { loadRecapCal } from "@/lib/rekap-cal-server";
import { periodeDariParams } from "@/lib/periode-server";
import {
  daftarTanggal,
  periodeBulanan,
  tambahHari,
  type PeriodeGajian,
} from "@/lib/periode";
import { query } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Export .xlsx rekap — hanya admin / admin_guru. Data dari Turso.
 * Mengikuti pemilih tampilan halaman Rekap:
 * - tampilan=bulanan: bulan kalender PERSIS perilaku lama (kalender
 *   rekap bulan itu, nama berkas DH_YYYY-MM.xlsx).
 * - tampilan=periode (bawaan): periode gajian aktif dari penyelesai
 *   terpusat — bulan kalender pada mode Bulanan; blok 14 hari pada
 *   mode 2 Minggu (14 kolom tanggal blok itu, tanggal Minggu merah).
 * Struktur & gaya DH dipertahankan; judul memuat label periode.
 */
export async function GET(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const sp = req.nextUrl.searchParams;
  const tampilan = sp.get("tampilan") === "bulanan" ? "bulanan" : "periode";

  let periode: PeriodeGajian;
  let calLoaded: Awaited<ReturnType<typeof loadRecapCal>> | null = null;
  if (tampilan === "bulanan") {
    const todayWIB = hariIniWIB();
    const year = Number(sp.get("year")) || Number(todayWIB.slice(0, 4));
    const month = Number(sp.get("month")) || Number(todayWIB.slice(5, 7));
    periode = periodeBulanan(year, month - 1);
    calLoaded = await loadRecapCal(year, month - 1);
  } else {
    const resolved = await periodeDariParams(sp);
    if (!resolved) {
      return NextResponse.json({ error: "Periode tidak valid." }, { status: 400 });
    }
    periode = resolved.periode;
    if (periode.mode === "bulanan") {
      const [y, m] = periode.dari.split("-").map(Number);
      calLoaded = await loadRecapCal(y, m - 1);
    }
  }
  const from = periode.dari;
  const to = periode.sampai;
  const gridDates = daftarTanggal(from, to);
  const dateIndex = new Map(gridDates.map((d, i) => [d, i]));
  // Lebar perDay: bulanan mempertahankan 31 sel warisan; periode 2
  // minggu selebar bloknya (14).
  const lebar = calLoaded ? 31 : gridDates.length;

  await ensureSelesaiColumns();
  await ensurePiketColumns();
  await ensureAdjustmentKinds();
  const [settings, profs, asg, att, adj] = await Promise.all([
    loadSettings(),
    query("SELECT * FROM users ORDER BY full_name"),
    query("SELECT * FROM teaching_assignments"),
    query("SELECT * FROM attendance WHERE status = 'acc' AND date >= ? AND date < ?", [from, to]),
    query("SELECT * FROM adjustments WHERE tanggal >= ? AND tanggal < ?", [from, to]),
  ]);

  const adjMap = new Map<string, { bonus: number; potongan: number }>();
  adj.forEach((a) => {
    const cur = adjMap.get(String(a.teacher_id)) || { bonus: 0, potongan: 0 };
    if (a.kind === "bonus") cur.bonus += Number(a.amount) || 0;
    else cur.potongan += Number(a.amount) || 0;
    adjMap.set(String(a.teacher_id), cur);
  });

  const teachers: RekapTeacher[] = profs
    .filter(
      (p) =>
        // Baris DATA guru: menaut ke barisnya sendiri, atau punya mapel ajar,
        // atau punya presensi pada periode ini (mis. hanya piket untuk guru lain).
        // (Bukan berdasarkan role — akun admin yang datanya guru tetap masuk.)
        p.teacher_id === p.id ||
        asg.some((a) => a.teacher_id === p.id) ||
        att.some((x) => x.teacher_id === p.id)
    )
    .map((p) => {
      // Sama seperti /api/rekap: baris mapel = mapel miliknya + mapel
      // guru lain yang ia ajar sebagai PIKET periode ini; sesi disaring
      // dengan assignment_id DAN teacher_id pengajar, jadi JP piket
      // masuk ke guru PENGGANTI, bukan guru yang digantikan.
      const ownAsg = asg.filter((a) => a.teacher_id === p.id);
      const ownIds = new Set(ownAsg.map((a) => String(a.id)));
      const piketAsgIds = new Set(
        att
          .filter(
            (x) =>
              x.teacher_id === p.id &&
              x.jenis === "piket" &&
              x.assignment_id &&
              !ownIds.has(String(x.assignment_id))
          )
          .map((x) => String(x.assignment_id))
      );
      const rows = [...ownAsg, ...asg.filter((a) => piketAsgIds.has(String(a.id)))]
        .map((a) => {
          const perDay = new Array(lebar).fill(0);
          att
            .filter((x) => x.assignment_id === a.id && x.teacher_id === p.id)
            .forEach((x) => {
              const idx = dateIndex.get(String(x.date));
              // JP EFEKTIF: sesi selesai dini dihitung dari jp_aktual.
              if (idx !== undefined) perDay[idx] += jpEfektif(x);
            });
          return { jenjang: String(a.jenjang), subject: String(a.subject), perDay };
        });
      const a2 = adjMap.get(String(p.id)) || { bonus: 0, potongan: 0 };
      return {
        name: String(p.full_name),
        rows,
        positionAllowance: Number(p.position_allowance) || 0,
        bonus: a2.bonus,
        potongan: a2.potongan,
      };
    })
    .filter((t) => t.rows.length > 0);

  // Kalender lembar: bulanan memakai resolver kalender rekap bulan
  // itu (satu sumber kebenaran dengan tabel web); periode 2 minggu
  // memakai tanggal-tanggal blok dengan hari Minggu diblok merah.
  const [py, pm] = periode.dari.split("-").map(Number);
  const wb = await buildRekapWorkbook({
    year: py,
    monthIdx0: pm - 1,
    teachers,
    settings,
    signDate: new Date(),
    daysCount: calLoaded ? calLoaded.cal.days : gridDates.length,
    redDates: calLoaded
      ? calLoaded.cal.red
      : gridDates
          .map((tgl, i) => {
            const [y, m, d] = tgl.split("-").map(Number);
            return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0 ? i + 1 : 0;
          })
          .filter((n) => n > 0),
    periodeLabel: periode.label,
    dayNumbers: calLoaded ? undefined : gridDates.map((tgl) => Number(tgl.slice(8, 10))),
  });
  const buf = await wb.xlsx.writeBuffer();
  const filename =
    tampilan === "bulanan"
      ? `DH_${periode.dari.slice(0, 7)}.xlsx`
      : `DH_${periode.dari}_${tambahHari(periode.sampai, -1)}.xlsx`;
  return new NextResponse(buf as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      // Anti-cache WAJIB: tanpa header ini respons unduhan boleh disimpan
      // & dipakai ulang oleh cache WebView/browser (URL unduh selalu sama),
      // sehingga berkas lama terkirim lagi walau pengaturan sudah berubah.
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      Pragma: "no-cache",
      Expires: "0",
    },
  });
}

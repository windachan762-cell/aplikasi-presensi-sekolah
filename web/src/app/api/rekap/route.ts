import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-server";
import { hariIniWIB, jpEfektif } from "@/lib/selesai";
import { ensureSelesaiColumns } from "@/lib/selesai-server";
import { ensurePiketColumns } from "@/lib/piket-server";
import { ensureAdjustmentKinds } from "@/lib/adjustments-server";
import { loadSettings } from "@/lib/honor-server";
import { loadRecapCal } from "@/lib/rekap-cal-server";
import { muatModeGajian, periodeDariParams } from "@/lib/periode-server";
import {
  daftarTanggal,
  periodeBulanan,
  type PeriodeGajian,
} from "@/lib/periode";
import { query } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Data rekap untuk layar admin (tabel persis format DH): per guru →
 * baris mapel dengan JP per tanggal + total & penyesuaian. Hanya
 * absensi berstatus 'acc' yang dihitung.
 *
 * DUA TAMPILAN (pemilih di halaman Rekap):
 * - tampilan=bulanan — rekap bulan kalender PERSIS perilaku lama
 *   (grid hari sebulan + pengaturan kalender rekap bulan itu).
 *   Selalu tersedia di kedua mode gajian.
 * - tampilan=periode (bawaan) — mengikuti MODE GAJIAN aktif: bulan
 *   kalender pada mode Bulanan; blok 14 hari terpilih pada mode
 *   2 Minggu (grid = 14 tanggal blok itu). Periode diturunkan dari
 *   penyelesai terpusat (lib/periode.ts) lewat ?periode=<kunci>.
 * Keanggotaan penyesuaian selalu dari tanggal efektifnya.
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

  await ensureSelesaiColumns();
  await ensurePiketColumns();
  await ensureAdjustmentKinds();
  const [settings, profs, asg, att, adj] = await Promise.all([
    loadSettings(),
    query(
      "SELECT id, email, full_name, role, teacher_id, position_allowance, totp_enabled, is_active, created_at FROM users ORDER BY full_name"
    ),
    query("SELECT * FROM teaching_assignments"),
    query("SELECT * FROM attendance WHERE status = 'acc' AND date >= ? AND date < ?", [from, to]),
    query("SELECT * FROM adjustments WHERE tanggal >= ? AND tanggal < ?", [from, to]),
  ]);

  const adjMap: Record<string, { bonus: number; potongan: number }> = {};
  adj.forEach((a) => {
    const cur = adjMap[String(a.teacher_id)] || { bonus: 0, potongan: 0 };
    if (a.kind === "bonus") cur.bonus += Number(a.amount) || 0;
    else cur.potongan += Number(a.amount) || 0;
    adjMap[String(a.teacher_id)] = cur;
  });

  const groups = profs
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
      // Baris mapel guru ini = mapel ajar MILIKNYA + mapel guru lain yang
      // periode ini ia ajar sebagai PIKET (pengganti). JP piket masuk ke
      // baris guru YANG MENGAJAR (pengganti) — bukan ke guru yang diganti:
      // penyaringan sesi selalu memasangkan assignment_id DAN teacher_id
      // si pengajar, jadi sesi piket tidak pernah terbaca di kelompok
      // guru yang digantikan.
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
          // Pada tampilan bulanan, pengaturan kalender boleh meminta
          // kolom LEBIH banyak dari hari bulan itu — perDay direntangkan
          // minimal selebar itu (sel ekstra tetap 0), seperti perilaku
          // lama yang selalu menyediakan 31 sel.
          const lebar = Math.max(gridDates.length, calLoaded?.cal.days ?? 0);
          const perDay = new Array(lebar).fill(0);
          att
            .filter((x) => x.assignment_id === a.id && x.teacher_id === p.id)
            .forEach((x) => {
              const idx = dateIndex.get(String(x.date));
              // JP EFEKTIF: sesi selesai dini dihitung dari jp_aktual.
              if (idx !== undefined) perDay[idx] += jpEfektif(x);
            });
          return {
            jenjang: String(a.jenjang),
            subject: String(a.subject),
            perDay,
            totalJp: perDay.reduce((s: number, v: number) => s + v, 0),
          };
        });
      const a2 = adjMap[String(p.id)] || { bonus: 0, potongan: 0 };
      const honor = rows.reduce((s, row) => s + row.totalJp * settings.tarif_jp, 0);
      // Penanda layar web (Excel tidak berubah): jumlah sesi periode ini
      // yang di-ACC tetapi berakhir dini ('JP tidak selesai').
      const diniCount = att.filter(
        (x) => x.teacher_id === p.id && x.selesai_jenis === "dini"
      ).length;
      return {
        teacher: {
          id: String(p.id),
          full_name: String(p.full_name),
          position_allowance: Number(p.position_allowance) || 0,
        },
        rows,
        adj: a2,
        diniCount,
        total: honor + (Number(p.position_allowance) || 0) + a2.bonus - a2.potongan,
      };
    });

  // Kolom grid: nomor tanggal kalender + penanda merah. Pada tampilan
  // bulanan penanda merah dari pengaturan kalender rekap bulan itu;
  // pada periode 2 minggu dari hari Minggu sebenarnya dalam blok.
  const kolom = gridDates.map((tgl) => {
    const nomor = Number(tgl.slice(8, 10));
    let merah: boolean;
    if (calLoaded) {
      merah = calLoaded.cal.red.includes(nomor);
    } else {
      const [y, m, d] = tgl.split("-").map(Number);
      merah = new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
    }
    return { tanggal: tgl, nomor, merah };
  });

  const state = await muatModeGajian();
  return NextResponse.json({
    settings,
    groups,
    tampilan,
    modeGajian: state.mode,
    periode: {
      mode: periode.mode,
      dari: periode.dari,
      sampai: periode.sampai,
      label: periode.label,
      kunci: periode.kunci,
    },
    kolom,
    calendar: calLoaded
      ? {
          days_in_month: calLoaded.cal.days,
          red_dates: calLoaded.cal.red,
          is_custom: calLoaded.isCustom,
        }
      : {
          days_in_month: gridDates.length,
          red_dates: kolom.filter((k) => k.merah).map((k) => k.nomor),
          is_custom: false,
        },
  });
}

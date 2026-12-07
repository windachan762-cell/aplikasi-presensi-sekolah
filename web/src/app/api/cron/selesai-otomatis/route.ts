import { NextRequest, NextResponse } from "next/server";
import { db, query } from "@/lib/db";
import { ensureSelesaiColumns } from "@/lib/selesai-server";
import { akhirTerencanaMs, selesaiEfektif } from "@/lib/selesai";
import {
  ambilKonfigCron,
  catatJalanCron,
  sekarangWibString,
} from "@/lib/cron-otomatis-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cron EKSTERNAL (cron-job.org, diatur admin di Pengaturan →
 * "Cron Eksternal — Selesai Otomatis Presensi"): dipanggil SETIAP
 * MENIT untuk MENULIS selesai_jenis='otomatis' ke sesi yang jam
 * selesai terencananya sudah lewat. Sebelumnya status itu hanya
 * DITURUNKAN saat dibaca (selesaiEfektif, lib/selesai.ts) — tidak
 * ada yang menuliskannya, jadi tidak ada momen pasti kapan sesi
 * berubah selesai. Cron bawaan Vercel hanya berjalan sekali sehari
 * (dipakai hapus foto lama), terlalu lambat untuk ini.
 *
 * Autentikasi: kunci rahasia per-aplikasi dari tabel
 * cron_otomatis_config (BUKAN settings — GET /api/settings terbuka
 * untuk semua pengguna masuk), dikirim sebagai ?kunci=… atau
 * header Authorization: Bearer …. Admin bisa menonaktifkan fitur
 * ini dan membuat ulang kuncinya dari Pengaturan.
 *
 * Presisi: selesai_at ditulis sebagai AKHIR TERENCANA sesi
 * (tanggal + jam selesai, WIB → ISO UTC) — BUKAN jam panggilan
 * cron — jadi catatan tetap tepat walau cron terlambat beberapa
 * menit. Sesi 'otomatis' dihitung JP PENUH oleh jpEfektif, jadi
 * jp_aktual/menit_awal/toleransi_menit/alasan_dini dibiarkan NULL.
 * Update memakai syarat selesai_jenis IS NULL (penjaga balapan yang
 * sama dengan penyelesaian manual): guru yang menekan tombol
 * Selesai pada detik yang sama tidak tertimpa.
 */
async function jalankan(req: NextRequest) {
  const konfig = await ambilKonfigCron();
  if (!konfig || !konfig.kunci) {
    return NextResponse.json(
      {
        error:
          "Cron selesai otomatis belum diatur — admin belum membuat kunci cron di Pengaturan.",
      },
      { status: 503 }
    );
  }
  const dariQuery = req.nextUrl.searchParams.get("kunci");
  const auth = req.headers.get("authorization") || "";
  const dariHeader = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length) : "";
  const diberikan = dariQuery || dariHeader;
  if (!diberikan || diberikan !== konfig.kunci) {
    return NextResponse.json({ error: "Kunci cron tidak valid." }, { status: 401 });
  }
  if (!konfig.aktif) {
    return NextResponse.json(
      { error: "Cron selesai otomatis sedang dinonaktifkan admin." },
      { status: 403 }
    );
  }

  await ensureSelesaiColumns();
  const now = Date.now();
  const kandidat = await query(
    "SELECT id, date, end_time, selesai_jenis FROM attendance " +
      "WHERE selesai_jenis IS NULL AND status != 'tolak'"
  );

  let diselesaikan = 0;
  for (const row of kandidat) {
    const sesi = {
      date: String(row.date),
      end_time: String(row.end_time),
      selesai_jenis: row.selesai_jenis,
    };
    if (selesaiEfektif(sesi, now) !== "otomatis") continue;
    const akhirMs = akhirTerencanaMs(sesi.date, sesi.end_time);
    if (Number.isNaN(akhirMs)) continue;
    const upd = await db().execute({
      sql: "UPDATE attendance SET selesai_jenis = 'otomatis', selesai_at = ? " +
        "WHERE id = ? AND selesai_jenis IS NULL",
      args: [new Date(akhirMs).toISOString(), String(row.id)],
    });
    if (upd.rowsAffected > 0) diselesaikan++;
  }

  await catatJalanCron(sekarangWibString(), diselesaikan);
  console.log(
    `[cron selesai-otomatis] ${diselesaikan} sesi diselesaikan dari ${kandidat.length} kandidat belum selesai.`
  );
  return NextResponse.json({
    ok: true,
    diselesaikan,
    diperiksa: kandidat.length,
  });
}

export const GET = jalankan;
export const POST = jalankan;

import { NextRequest, NextResponse } from "next/server";
import { requireTeach, err } from "@/lib/api-server";
import { db, queryOne } from "@/lib/db";
import { ensureSelesaiColumns } from "@/lib/selesai-server";
import { loadSettings } from "@/lib/honor-server";
import { akhirTerencanaMs, hitungJpSelesai, type HitunganSelesai } from "@/lib/selesai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Tandai sesi mengajar SELESAI — hanya guru pemilik sesi.
 *
 * DUA tombol eksplisit di UI, body membawa `mode`-nya:
 * - mode 'normal' (tombol "Selesai") → selesai 'manual';
 * - mode 'dini' (tombol "Tidak Selesai") → selesai 'dini': alasan
 *   WAJIB (tidak kosong, maks 300 karakter), label "JP Tidak
 *   Selesai" untuk admin;
 * - tanpa mode (pemanggil lama): diputuskan dari waktu WIB sekarang
 *   vs akhir terencana — sudah lewat → 'manual'; belum → 'dini'.
 *
 * LOGIKA PINTAR GAJI (keputusan user 7 Des 2026): untuk SEMUA
 * penyelesaian manual/dini, JP yang dibayar dihitung server dari
 * DURASI NYATA (jam mulai tercatat → jam tombol ditekan, jam server
 * WIB) lewat hitungJpSelesai() di lib/selesai.ts — JP tuntas dari
 * durasi + bonus toleransi; penyelesaian di/setelah akhir terencana
 * menghasilkan JP penuh. Hasilnya DIBEKUKAN ke baris sesi:
 * `jp_aktual` (JP efektif), `menit_awal`, `toleransi_menit`, dan
 * `selesai_at` (jam selesai aktual) — pengaturan yang berubah
 * belakangan tidak menulis ulang sesi lama. `jp_aktual` dari klien
 * (cara lama) TIDAK lagi dipakai; server yang menghitung.
 *
 * Sesi berstatus 'tolak' tidak bisa diselesaikan; sesi yang sudah
 * ditandai selesai ditolak 409. Update memakai syarat
 * `selesai_jenis IS NULL` agar dua permintaan bersamaan tidak
 * saling menimpa (yang kalah menerima 409).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const r = await requireTeach();
  if ("res" in r) return r.res;
  await ensureSelesaiColumns();

  const row = await queryOne("SELECT * FROM attendance WHERE id = ?", [params.id]);
  if (!row) return err("Sesi presensi tidak ditemukan.", 404);
  if (String(row.teacher_id) !== (r.access.teacherId as string)) {
    return err("Sesi ini bukan milik Anda — hanya guru pengajar sesi ini yang bisa menyelesaikannya.", 403);
  }
  if (row.status === "tolak") {
    return err("Sesi yang ditolak admin tidak bisa ditandai selesai.", 422);
  }
  if (row.selesai_jenis) {
    return err("Sesi ini sudah ditandai selesai sebelumnya.", 409);
  }

  const now = Date.now();
  const akhir = akhirTerencanaMs(String(row.date), String(row.end_time));
  const selesaiAt = new Date(now).toISOString();
  const jp = Number(row.jp) || 0;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const mode = typeof b.mode === "string" ? b.mode : "";

  // Hitungan pintar dari pengaturan SAAT INI — dibekukan ke baris.
  const settings = await loadSettings();
  const hitungan: HitunganSelesai = hitungJpSelesai(
    {
      date: String(row.date),
      start_time: String(row.start_time),
      end_time: String(row.end_time),
      jp,
    },
    settings.menit_per_jp,
    settings.toleransi_selesai_menit,
    now
  );

  async function tandai(jenis: "manual" | "dini", alasan: string | null) {
    const upd = await db().execute({
      sql: "UPDATE attendance SET selesai_jenis = ?, selesai_at = ?, jp_aktual = ?, menit_awal = ?, toleransi_menit = ?, alasan_dini = ? WHERE id = ? AND selesai_jenis IS NULL",
      args: [
        jenis,
        selesaiAt,
        hitungan.jpEfektif,
        hitungan.menitAwal,
        hitungan.toleransiEfektif,
        alasan,
        params.id,
      ],
    });
    if (upd.rowsAffected === 0) {
      return err("Sesi ini sudah ditandai selesai sebelumnya.", 409);
    }
    return NextResponse.json({
      ok: true,
      jenis,
      jp_efektif: hitungan.jpEfektif,
      jp_rencana: jp,
      menit_awal: hitungan.menitAwal,
      toleransi: hitungan.toleransiEfektif,
      dikurangi: hitungan.dikurangi,
    });
  }

  function alasanDariBody(): string | null {
    return typeof b.alasan === "string" ? b.alasan.trim() : "";
  }

  async function tandaiDini() {
    const alasan = alasanDariBody();
    if (alasan === "" || alasan === null) {
      return err(
        "Untuk mengakhiri sesi lebih awal (Tidak Selesai), isi alasannya — JP yang dibayar dihitung otomatis dari jam mengajar Anda."
      );
    }
    if (alasan.length > 300) {
      return err("Alasan maksimal 300 karakter.");
    }
    return tandai("dini", alasan);
  }

  // Mode eksplisit dari dua tombol UI: satu tombol = satu hasil.
  if (mode === "normal") return tandai("manual", null);
  if (mode === "dini") return tandaiDini();
  if (mode !== "") return err("Mode penyelesaian sesi tidak dikenal.");

  // Tanpa mode (pemanggil lama): jam pelajaran sudah berakhir →
  // manual; belum berakhir → aturan dini (alasan wajib).
  if (!Number.isNaN(akhir) && now >= akhir) return tandai("manual", null);
  return tandaiDini();
}

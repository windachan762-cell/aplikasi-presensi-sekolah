import { query, queryOne } from "./db";
import { periodKey } from "./format";
import { jpEfektif } from "./selesai";
import { ensureSelesaiColumns } from "./selesai-server";
import { ensurePiketColumns } from "./piket-server";
import { ensureAdjustmentKinds, labelPenyesuaian } from "./adjustments-server";
import { periodeBulanan, type PeriodeGajian } from "./periode";
import { DEFAULT_SETTINGS, type AppSettings } from "./types";
import type { HonorSummary } from "./honor";

export async function loadSettings(): Promise<AppSettings> {
  const rows = await query("SELECT key, value FROM settings");
  const settings: AppSettings = { ...DEFAULT_SETTINGS };
  rows.forEach((r) => {
    const k = String(r.key) as keyof AppSettings;
    if (k === "tarif_jp") settings.tarif_jp = Number(r.value) || settings.tarif_jp;
    else if (k === "menit_per_jp") {
      const n = Number(r.value);
      if (Number.isInteger(n) && n >= 1 && n <= 240) settings.menit_per_jp = n;
    } else if (k === "toleransi_selesai_menit") {
      const n = Number(r.value);
      if (Number.isInteger(n) && n >= 0 && n <= 240) settings.toleransi_selesai_menit = n;
    } else if (k === "mode_gajian") {
      if (r.value === "dua_mingguan" || r.value === "bulanan") {
        settings.mode_gajian = r.value;
      }
    } else if (k === "gajian_siklus_mulai") {
      const v = String(r.value);
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) settings.gajian_siklus_mulai = v;
    } else if (k in settings) settings[k] = String(r.value) as never;
  });
  return settings;
}

/**
 * Honor 1 guru untuk 1 PERIODE GAJIAN (penyelesai terpusat
 * lib/periode.ts) — HANYA absensi berstatus 'acc' yang dihitung.
 * Keanggotaan penyesuaian ditentukan dari TANGGAL EFEKTIF-nya
 * (adjustments.tanggal) di dalam rentang periode — pada mode
 * Bulanan ini identik dengan agregasi per bulan lama, karena baris
 * lama ter-backfill tanggal = tanggal 1 bulannya.
 * Tunjangan jabatan dihitung PENUH per periode gajian (kedua mode).
 */
export async function computeHonorServer(
  teacherId: string,
  periode: PeriodeGajian
): Promise<HonorSummary> {
  await ensureSelesaiColumns();
  await ensurePiketColumns();
  await ensureAdjustmentKinds();
  const [settings, teacher, att, adj] = await Promise.all([
    loadSettings(),
    queryOne("SELECT position_allowance FROM users WHERE id = ?", [teacherId]),
    query(
      "SELECT jp, selesai_jenis, jp_aktual, jenis FROM attendance WHERE teacher_id = ? AND status = 'acc' AND date >= ? AND date < ?",
      [teacherId, periode.dari, periode.sampai]
    ),
    query(
      "SELECT kind, amount, note, kind_name, direction FROM adjustments WHERE teacher_id = ? AND tanggal >= ? AND tanggal < ? ORDER BY created_at ASC",
      [teacherId, periode.dari, periode.sampai]
    ),
  ]);
  // JP EFEKTIF: sesi selesai dini ('dini') dihitung dari jp_aktual.
  // Dipisah per JENIS presensi: mengajar vs piket (pengganti) — slip
  // menampilkan "Honor Guru Piket" sebagai baris sendiri; total gaji
  // tetap gabungan keduanya.
  let jpMengajar = 0;
  let jpPiket = 0;
  att.forEach((r) => {
    if (r.jenis === "piket") jpPiket += jpEfektif(r);
    else jpMengajar += jpEfektif(r);
  });
  const totalJp = jpMengajar + jpPiket;
  let bonus = 0;
  let potongan = 0;
  const rincianBonus: HonorSummary["rincianBonus"] = [];
  const rincianPotongan: HonorSummary["rincianPotongan"] = [];
  adj.forEach((a) => {
    const amount = Number(a.amount) || 0;
    if (a.kind === "bonus") {
      bonus += amount;
      rincianBonus.push({ label: labelPenyesuaian(a), amount });
    } else {
      potongan += amount;
      rincianPotongan.push({ label: labelPenyesuaian(a), amount });
    }
  });
  const honorMengajar = jpMengajar * settings.tarif_jp;
  const honorPiket = jpPiket * settings.tarif_jp;
  const honorJp = honorMengajar + honorPiket;
  const tunjangan = Number(teacher?.position_allowance) || 0;
  return {
    totalJp,
    honorJp,
    jpMengajar,
    jpPiket,
    honorMengajar,
    honorPiket,
    tunjangan,
    bonus,
    potongan,
    total: honorJp + tunjangan + bonus - potongan,
    tarif: settings.tarif_jp,
    rincianBonus,
    rincianPotongan,
  };
}

/** Kompat mundur: honor satu bulan kalender (periode bulanan). */
export async function computeHonorServerBulan(
  teacherId: string,
  year: number,
  monthIdx0: number
): Promise<HonorSummary> {
  return computeHonorServer(teacherId, periodeBulanan(year, monthIdx0));
}

export { periodKey };

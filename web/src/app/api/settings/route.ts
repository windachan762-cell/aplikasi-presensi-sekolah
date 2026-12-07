import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireUser, err } from "@/lib/api-server";
import { query, run } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Semua pengaturan (key-value) — boleh dibaca user yang masuk. */
export async function GET() {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const rows = await query("SELECT key, value FROM settings");
  const settings: Record<string, string> = {};
  rows.forEach((row) => (settings[String(row.key)] = String(row.value)));
  return NextResponse.json({ settings });
}

/** Tulis satu pengaturan (admin). */
export async function PUT(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const key = String(b.key || "");
  if (!key) return err("Key wajib ada.");
  let value = String(b.value ?? "");
  if (key === "menit_per_jp") {
    const n = Number(b.value);
    if (!Number.isInteger(n) || n < 1 || n > 240) {
      return err("Lama 1 JP harus bilangan bulat antara 1–240 menit.");
    }
    value = String(n);
  }
  if (key === "toleransi_selesai_menit") {
    const n = Number(b.value);
    if (!Number.isInteger(n) || n < 0 || n > 240) {
      return err("Toleransi selesai awal harus bilangan bulat antara 0–240 menit.");
    }
    value = String(n);
  }
  if (key === "mode_gajian") {
    // Pengelolaan resmi lewat /api/admin/mode-gajian; jalur umum ini
    // tetap divalidasi agar tidak ada nilai liar yang tersimpan.
    if (value !== "bulanan" && value !== "dua_mingguan") {
      return err("Mode gajian tidak valid.");
    }
  }
  if (key === "gajian_siklus_mulai") {
    if (value !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return err("Tanggal periode gajian pertama harus berformat yyyy-mm-dd.");
    }
  }
  await run(
    "INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value]
  );
  return NextResponse.json({ ok: true });
}

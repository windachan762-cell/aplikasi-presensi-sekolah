import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, err } from "@/lib/api-server";
import { queryOne, run } from "@/lib/db";
import { loadSettings } from "@/lib/honor-server";
import { anchorBawaan, anchorEfektif, ymdValid } from "@/lib/periode";
import { hariIniWIB } from "@/lib/selesai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PENGELOLAAN MODE GAJIAN — KHUSUS ADMIN (requireAdmin: non-admin
 * selalu 403, termasuk guru). Mode & tanggal mulai periode pertama tersimpan
 * sebagai kunci settings `mode_gajian` & `gajian_siklus_mulai`;
 * pembacaan mode untuk tampilan berjalan lewat loadSettings &
 * penyelesai terpusat lib/periode.ts.
 */

async function bacaState() {
  const settings = await loadSettings();
  const tersimpan = ymdValid(settings.gajian_siklus_mulai)
    ? settings.gajian_siklus_mulai
    : "";
  const today = hariIniWIB();
  return {
    mode: settings.mode_gajian,
    siklusMulai: tersimpan || null,
    /** Jangkar yang akan berlaku (tersimpan / bawaan terhitung). */
    anchorEfektif: anchorEfektif(tersimpan || null, today),
    /** Usulan bawaan untuk isian tanggal: Senin pekan tanggal 1
     *  bulan berjalan. */
    anchorBawaan: anchorBawaan(today),
  };
}

export async function GET() {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  return NextResponse.json(await bacaState());
}

export async function PUT(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const mode = String(b.mode || "");
  if (mode !== "bulanan" && mode !== "dua_mingguan") {
    return err("Mode gajian tidak valid — pilih Per Bulan atau Per 2 Minggu.");
  }
  let siklus = String(b.siklus_mulai || "").trim();
  if (mode === "dua_mingguan") {
    if (!siklus) {
      // Pertama kali mengaktifkan tanpa tanggal: pakai bawaan
      // terhitung (Senin pekan tanggal 1 bulan berjalan).
      const existing = await queryOne(
        "SELECT value FROM settings WHERE key = 'gajian_siklus_mulai'"
      );
      siklus =
        existing && ymdValid(String(existing.value))
          ? String(existing.value)
          : anchorBawaan(hariIniWIB());
    }
    if (!ymdValid(siklus)) {
      return err("Tanggal periode gajian pertama tidak valid (format yyyy-mm-dd).");
    }
  }
  await run(
    "INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ["mode_gajian", mode]
  );
  if (mode === "dua_mingguan" || siklus) {
    await run(
      "INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ["gajian_siklus_mulai", siklus]
    );
  }
  return NextResponse.json({ ok: true, ...(await bacaState()) });
}

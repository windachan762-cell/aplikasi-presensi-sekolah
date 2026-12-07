import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, err } from "@/lib/api-server";
import { newId, query, run } from "@/lib/db";
import {
  adjustmentKindUsedBy,
  ensureAdjustmentKinds,
  getAdjustmentKind,
  listAdjustmentKinds,
} from "@/lib/adjustments-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cleanName = (s: string) => s.trim().replace(/\s+/g, " ");

/**
 * Katalog JENIS PENYESUAIAN (data induk) — KHUSUS ADMIN. Meniru
 * /api/positions: admin mengelola jenis dari halaman Honor &
 * Penyesuaian (seksi "Kelola Jenis Penyesuaian"); form penyesuaian
 * memilih jenis dari katalog ini.
 * GET: semua jenis + usedBy (jumlah entri pemakai).
 * POST: tambah {name, direction: 'tambah'|'kurang'} — duplikat nama
 * (tidak peka huruf) ditolak 409.
 * DELETE: hapus {id} — jenis BAWAAN terkunci (403); jenis yang
 * sudah dipakai entri penyesuaian mana pun ditolak 409.
 */
export async function GET() {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const kinds = await listAdjustmentKinds();
  return NextResponse.json({ kinds });
}

export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensureAdjustmentKinds();
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = cleanName(String(b.name || ""));
  const direction = String(b.direction || "");
  if (!name) return err("Nama jenis wajib diisi.");
  if (direction !== "tambah" && direction !== "kurang") {
    return err("Arah jenis tidak valid: pilih Penambah (+) atau Pengurang (−).");
  }
  const dup = await query(
    "SELECT id FROM adjustment_kinds WHERE LOWER(name) = LOWER(?)",
    [name]
  );
  if (dup.length) return err(`Jenis penyesuaian ${name} sudah ada di katalog.`, 409);
  const id = newId();
  await run(
    "INSERT INTO adjustment_kinds (id, name, direction, is_builtin) VALUES (?,?,?,0)",
    [id, name, direction]
  );
  return NextResponse.json({ ok: true, id });
}

export async function DELETE(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensureAdjustmentKinds();
  const { id } = (await req.json().catch(() => ({}))) as { id?: string };
  if (!id) return err("ID wajib ada.");
  const kind = await getAdjustmentKind(id);
  if (!kind) return err("Jenis penyesuaian tidak ditemukan di katalog.", 404);
  if (kind.is_builtin) {
    return err(
      `Jenis ${kind.name} adalah jenis bawaan dan tidak bisa dihapus.`,
      403
    );
  }
  const usedBy = await adjustmentKindUsedBy(id);
  if (usedBy > 0) {
    return err(
      `Jenis ${kind.name} sudah dipakai ${usedBy} penyesuaian, tidak bisa dihapus dari katalog.`,
      409
    );
  }
  await run("DELETE FROM adjustment_kinds WHERE id = ?", [id]);
  return NextResponse.json({ ok: true });
}

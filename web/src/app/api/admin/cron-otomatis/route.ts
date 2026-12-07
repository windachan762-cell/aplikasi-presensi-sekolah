import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, err } from "@/lib/api-server";
import {
  acakUlangKunciCron,
  ambilKonfigCron,
  pastikanKunciCron,
  setAktifCron,
  type KonfigCronOtomatis,
} from "@/lib/cron-otomatis-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Pengelolaan CRON EKSTERNAL selesai-otomatis — KHUSUS ADMIN
 * (requireAdmin: non-admin selalu 403). Kunci cron tinggal di tabel
 * cron_otomatis_config dan TIDAK PERNAH keluar lewat /api/settings;
 * satu-satunya jalur membacanya adalah respons di sini (admin),
 * dalam bentuk URL lengkap yang siap ditempel ke cron-job.org.
 * GET tidak pernah membuat kunci — pembuatan eksplisit lewat POST
 * aksi 'buat' agar admin sadar kapan link mulai berlaku.
 */
function muatPayload(req: NextRequest) {
  return ambilKonfigCron().then((konfig) => bentukPayload(req, konfig));
}

function bentukPayload(req: NextRequest, konfig: KonfigCronOtomatis | null) {
  const kunci = konfig?.kunci || null;
  return {
    aktif: konfig ? konfig.aktif : true,
    kunciAda: Boolean(kunci),
    url: kunci
      ? `${req.nextUrl.origin}/api/cron/selesai-otomatis?kunci=${kunci}`
      : null,
    terakhir_jalan: konfig?.terakhir_jalan ?? null,
    terakhir_jumlah: konfig?.terakhir_jumlah ?? null,
  };
}

export async function GET(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  return NextResponse.json(await muatPayload(req));
}

export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const aksi = String(b.aksi || "");
  if (aksi === "buat") {
    await pastikanKunciCron();
  } else if (aksi === "acak-ulang") {
    await acakUlangKunciCron();
  } else if (aksi === "aktif") {
    if (typeof b.nilai !== "boolean") {
      return err("Nilai aktif harus true atau false.");
    }
    await setAktifCron(b.nilai);
  } else {
    return err("Aksi cron tidak dikenal.");
  }
  return NextResponse.json(await muatPayload(req));
}

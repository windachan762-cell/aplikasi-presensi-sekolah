import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import { createHash } from "crypto";
import path from "path";
import { requireAdmin, err } from "@/lib/api-server";
import { isDbConfigured, queryOne, run } from "@/lib/db";
import { deleteLogo, readLogo, saveLogo } from "@/lib/blob";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Logo sekolah — satu-satunya sumber logo untuk seluruh aplikasi.
 *
 * GET (PUBLIK, tanpa login): menyajikan logo aktif. Bila admin pernah
 * mengganti logo, pathname-nya tersimpan di settings.logo_path dan
 * berkasnya diambil dari Vercel Blob privat / penyimpanan lokal; bila
 * belum, disajikan berkas bawaan public/logo-sekolah.png. Semua halaman
 * (depan, login, sidebar) memakai <img src="/api/logo"> lewat komponen
 * Logo bersama, jadi pergantian logo langsung berlaku tanpa redeploy.
 */
const ALLOWED: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/svg+xml": ".svg",
};
const MAX_BYTES = 2 * 1024 * 1024; // 2 MB

/**
 * Periksa ISI berkas (magic bytes), bukan hanya MIME yang diklaim klien:
 * berkas acak yang dikirim dengan tipe "image/png" palsu harus ditolak
 * (audit 2026-12-06: 2000 byte acak bertipe image/png sempat diterima).
 * SVG berbasis teks: wajib memuat elemen <svg> dan DITOLAK bila memuat
 * <script> (logo disajikan dari origin yang sama).
 */
function isiSesuaiFormat(data: Buffer, type: string): boolean {
  if (type === "image/png") {
    return (
      data.length > 8 &&
      data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    );
  }
  if (type === "image/jpeg") {
    return data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  }
  if (type === "image/webp") {
    return (
      data.length > 12 &&
      data.toString("ascii", 0, 4) === "RIFF" &&
      data.toString("ascii", 8, 12) === "WEBP"
    );
  }
  if (type === "image/svg+xml") {
    const head = data.toString("utf8", 0, 2048).trimStart().toLowerCase();
    return (
      (head.startsWith("<svg") || head.startsWith("<?xml")) &&
      head.includes("<svg") &&
      !head.includes("<script")
    );
  }
  return false;
}

async function currentLogoPath(): Promise<string> {
  if (!isDbConfigured) return "";
  try {
    const row = await queryOne("SELECT value FROM settings WHERE key = 'logo_path'");
    return row ? String(row.value || "") : "";
  } catch {
    return "";
  }
}

async function defaultLogo(): Promise<NextResponse> {
  const file = path.join(process.cwd(), "public", "logo-sekolah.png");
  const data = await fs.readFile(file);
  return new NextResponse(data as unknown as BodyInit, {
    headers: {
      "Content-Type": "image/png",
      // Berkas bawaan hanya berubah lewat deploy — boleh disegarkan
      // di latar (SWR) agar muatan berulang tidak mengunduh ulang.
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
}

export async function GET(req: NextRequest) {
  const logoPath = await currentLogoPath();
  if (logoPath) {
    const logo = await readLogo(logoPath);
    if (logo) {
      // ETag dari HASH ISI berkas: "no-cache" tetap memaksa
      // revalidasi (logo gantian admin langsung terlihat), tetapi
      // peramban yang isinya belum berubah menerima 304 TANPA badan
      // — menghemat unduhan ulang ±86 kB di setiap muatan halaman
      // (temuan ukur kinerja 2026-12-07: /api/logo lebih lambat &
      // lebih besar daripada halaman login itu sendiri).
      const etag = `"logo-${createHash("sha256").update(logo.data).digest("hex").slice(0, 24)}"`;
      if (req.headers.get("if-none-match") === etag) {
        return new NextResponse(null, {
          status: 304,
          headers: { ETag: etag, "Cache-Control": "no-cache" },
        });
      }
      return new NextResponse(logo.data as unknown as BodyInit, {
        headers: {
          "Content-Type": logo.contentType,
          // no-cache: logo hasil gantian admin harus langsung terlihat.
          "Cache-Control": "no-cache",
          ETag: etag,
        },
      });
    }
  }
  return defaultLogo();
}

/** Ganti logo (admin): unggah berkas gambar, simpan, catat di settings. */
export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const form = await req.formData().catch(() => null);
  const file = form?.get("logo");
  if (!file || typeof file === "string") return err("Berkas logo wajib dipilih.");
  const ext = ALLOWED[file.type];
  if (!ext) return err("Format logo harus PNG, JPG, WEBP, atau SVG.");
  if (file.size > MAX_BYTES) return err("Ukuran logo maksimal 2 MB.");
  const data = Buffer.from(await file.arrayBuffer());
  if (!isiSesuaiFormat(data, file.type)) {
    return err("Isi berkas tidak sesuai format gambar yang dipilih. Pastikan berkasnya benar-benar gambar.");
  }
  const old = await currentLogoPath();
  const saved = await saveLogo(data, `logo${ext}`, file.type);
  await run(
    "INSERT INTO settings (key, value) VALUES ('logo_path', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [saved]
  );
  if (old && old !== saved) await deleteLogo(old);
  return NextResponse.json({ ok: true, logo: "/api/logo" });
}

/** Kembalikan logo bawaan (admin). */
export async function DELETE() {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const old = await currentLogoPath();
  await run("DELETE FROM settings WHERE key = 'logo_path'");
  if (old) await deleteLogo(old);
  return NextResponse.json({ ok: true, logo: "/api/logo" });
}

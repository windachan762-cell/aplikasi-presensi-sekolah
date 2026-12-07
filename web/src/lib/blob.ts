import { promises as fs } from "fs";
import path from "path";

/**
 * Penyimpanan foto bukti mengajar.
 *
 * Produksi: Vercel Blob PRIVAT (perlu BLOB_READ_WRITE_TOKEN) dengan
 * prefix 'bukti/'. Nilai yang disimpan di kolom attendance.photo_url
 * adalah PATHNAME blob (bukan URL) — foto hanya pernah disajikan ke
 * browser lewat route terautentikasi /api/foto/[id] yang mengambilnya
 * dari server.
 *
 * Dev lokal tanpa token blob: fallback ke folder public/uploads/bukti/
 * dan nilai tersimpan berbentuk 'local:bukti/<nama-file>'.
 */
export const hasBlobToken = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
const LOCAL_PREFIX = "local:";

export async function savePhoto(
  data: Buffer,
  filename: string,
  contentType: string
): Promise<string> {
  // Spasi DIPERTAHANKAN: nama simpanan foto bukti memang berbentuk
  // "Bukti Presensi {Nama} {tanggal} {jam}.jpg" dan harus tersimpan
  // persis seperti itu. Karakter lain di luar daftar aman → "_".
  const safe = filename.replace(/[^a-zA-Z0-9._ -]/g, "_");
  const pathname = `bukti/${safe}`;
  if (hasBlobToken) {
    const { put } = await import("@vercel/blob");
    await put(pathname, data, { access: "private", contentType });
    return pathname;
  }
  const dir = path.join(process.cwd(), "public", "uploads", "bukti");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, path.basename(pathname)), data);
  return LOCAL_PREFIX + pathname;
}

/** Hapus satu foto (dipakai cron pembersih foto >60 hari). */
export async function deletePhoto(photoUrl: string): Promise<boolean> {
  try {
    if (photoUrl.startsWith(LOCAL_PREFIX)) {
      const rel = photoUrl.slice(LOCAL_PREFIX.length);
      const file = path.join(process.cwd(), "public", "uploads", rel);
      await fs.unlink(file).catch(() => null);
      return true;
    }
    if (hasBlobToken) {
      const { del } = await import("@vercel/blob");
      await del(photoUrl);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/* ---------- Logo sekolah (bisa diganti admin) ----------
 * Berbeda dari foto bukti: logo disimpan dengan prefix 'logo/' dan
 * disajikan PUBLIK lewat /api/logo (pengunjung belum login harus bisa
 * melihatnya di halaman depan & login). Nilai settings.logo_path adalah
 * pathname blob atau 'local:logo/<file>' untuk fallback lokal. */
export async function saveLogo(
  data: Buffer,
  filename: string,
  contentType: string
): Promise<string> {
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
  const pathname = `logo/${Date.now()}-${safe}`;
  if (hasBlobToken) {
    const { put } = await import("@vercel/blob");
    await put(pathname, data, { access: "private", contentType });
    return pathname;
  }
  const dir = path.join(process.cwd(), "public", "uploads", "logo");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, path.basename(pathname)), data);
  return LOCAL_PREFIX + pathname;
}

export async function readLogo(
  logoPath: string
): Promise<{ data: Buffer; contentType: string } | null> {
  try {
    if (logoPath.startsWith(LOCAL_PREFIX)) {
      const rel = logoPath.slice(LOCAL_PREFIX.length);
      const file = path.join(process.cwd(), "public", "uploads", rel);
      const data = await fs.readFile(file);
      const ext = path.extname(file).toLowerCase();
      const contentType =
        ext === ".png"
          ? "image/png"
          : ext === ".webp"
            ? "image/webp"
            : ext === ".svg"
              ? "image/svg+xml"
              : "image/jpeg";
      return { data, contentType };
    }
    if (hasBlobToken) {
      const { get } = await import("@vercel/blob");
      const res = await get(logoPath, { access: "private" });
      if (!res || res.statusCode !== 200 || !res.stream) return null;
      const buf = Buffer.from(await new Response(res.stream).arrayBuffer());
      return { data: buf, contentType: res.blob.contentType || "image/png" };
    }
    return null;
  } catch {
    return null;
  }
}

export async function deleteLogo(logoPath: string): Promise<void> {
  try {
    if (logoPath.startsWith(LOCAL_PREFIX)) {
      const rel = logoPath.slice(LOCAL_PREFIX.length);
      await fs
        .unlink(path.join(process.cwd(), "public", "uploads", rel))
        .catch(() => null);
      return;
    }
    if (hasBlobToken) {
      const { del } = await import("@vercel/blob");
      await del(logoPath);
    }
  } catch {
    /* abaikan: membersihkan logo lama bersifat best-effort */
  }
}

export async function readPhoto(
  photoUrl: string
): Promise<{ data: Buffer; contentType: string } | null> {
  try {
    if (photoUrl.startsWith(LOCAL_PREFIX)) {
      const rel = photoUrl.slice(LOCAL_PREFIX.length);
      const file = path.join(process.cwd(), "public", "uploads", rel);
      const data = await fs.readFile(file);
      const ext = path.extname(file).toLowerCase();
      const contentType =
        ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
      return { data, contentType };
    }
    if (hasBlobToken) {
      const { get } = await import("@vercel/blob");
      const res = await get(photoUrl, { access: "private" });
      if (!res || res.statusCode !== 200 || !res.stream) return null;
      const buf = Buffer.from(await new Response(res.stream).arrayBuffer());
      return { data: buf, contentType: res.blob.contentType || "image/jpeg" };
    }
    return null;
  } catch {
    return null;
  }
}

/* ---------- TTD Digital (gambar tanda tangan per akun) ----------
 * Pola penyimpanan sama dengan foto bukti: Vercel Blob PRIVAT dengan
 * prefix 'ttd/' dan nilai tersimpan berupa PATHNAME (bukan URL) di
 * kolom users.ttd_path — berkas hanya pernah diambil dari server
 * (pratinjau Pengaturan lewat route bersesi /api/ttd/image, dan
 * penyematan ke PDF dilakukan server-side). Fallback lokal dev:
 * 'local:ttd/<nama-file>' di public/uploads/ttd/. */
export async function saveSignature(
  data: Buffer,
  filename: string
): Promise<string> {
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
  const pathname = `ttd/${safe}`;
  if (hasBlobToken) {
    const { put } = await import("@vercel/blob");
    await put(pathname, data, { access: "private", contentType: "image/png" });
    return pathname;
  }
  const dir = path.join(process.cwd(), "public", "uploads", "ttd");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, path.basename(pathname)), data);
  return LOCAL_PREFIX + pathname;
}

/** Baca berkas TTD — mekaniknya identik foto bukti (pathname privat). */
export async function readSignature(
  ttdPath: string
): Promise<{ data: Buffer; contentType: string } | null> {
  return readPhoto(ttdPath);
}

/** Hapus berkas TTD (best-effort, sama seperti foto bukti). */
export async function deleteSignature(ttdPath: string): Promise<void> {
  await deletePhoto(ttdPath).catch(() => false);
}

/* ---------- Jadwal Pelajaran (PDF, dikelola admin) ----------
 * PDF jadwal diunggah LANGSUNG dari browser admin ke Vercel Blob
 * privat (client upload, lihat /api/admin/jadwal/upload) dengan
 * pathname 'jadwal/<id>.pdf' — server tidak pernah menerima isi
 * berkasnya. Yang disimpan di tabel jadwal_pdf adalah PATHNAME itu;
 * berkas hanya disajikan ke pengguna yang masuk lewat route
 * terautentikasi /api/jadwal/[id]/file. Baca/hapus di sini mengikuti
 * pola foto bukti (termasuk fallback 'local:' untuk dev — berkas
 * lokal hanya ada bila pernah ditulis savePhoto-style; unggahan
 * klien memang butuh token blob). */
export async function readJadwalPdf(
  jadwalPath: string
): Promise<{ data: Buffer; contentType: string } | null> {
  try {
    if (jadwalPath.startsWith(LOCAL_PREFIX)) {
      const rel = jadwalPath.slice(LOCAL_PREFIX.length);
      const file = path.join(process.cwd(), "public", "uploads", rel);
      const data = await fs.readFile(file);
      return { data, contentType: "application/pdf" };
    }
    if (hasBlobToken) {
      const { get } = await import("@vercel/blob");
      const res = await get(jadwalPath, { access: "private" });
      if (!res || res.statusCode !== 200 || !res.stream) return null;
      const buf = Buffer.from(await new Response(res.stream).arrayBuffer());
      return { data: buf, contentType: res.blob.contentType || "application/pdf" };
    }
    return null;
  } catch {
    return null;
  }
}

/** Hapus berkas jadwal — mekaniknya identik hapus foto bukti. */
export async function deleteJadwalPdf(jadwalPath: string): Promise<boolean> {
  return deletePhoto(jadwalPath);
}

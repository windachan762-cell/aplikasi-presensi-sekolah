/**
 * Kompresi foto bukti di sisi klien, SEBELUM diunggah.
 *
 * Foto kamera HP mentah bisa 2–5 MB; jatah Vercel Blob gratis cuma 1 GB.
 * Foto di-decode, di-resize proporsional (maks 1280px), lalu di-encode
 * JPEG kualitas 0.8. Bila masih >400 KB, kualitas diturunkan bertahap
 * (0.7, 0.6) lalu skala diturunkan (1024px, 800px) sampai ≤±350 KB.
 *
 * Fallback aman: bila decode/canvas gagal (mis. HEIC yang tidak bisa
 * dibaca browser), file ASLI dikembalikan apa adanya — absensi tidak
 * boleh gagal gara-gara kompresi.
 */

export interface CompressedPhoto {
  file: File;
  originalSize: number;
  finalSize: number;
  compressed: boolean;
}

const MAX_DIM = 1280;
const TARGET_MAX = 400 * 1024; // di atas ini, turunkan kualitas/skala
const QUALITIES = [0.8, 0.7, 0.6];
const FALLBACK_SCALES = [1024, 800];

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  // createImageBitmap lebih cepat & menghormati orientasi EXIF.
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  } catch {
    const bmp = await createImageBitmap(file);
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  }
}

function decodeViaImg(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () =>
      resolve({
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        close: () => URL.revokeObjectURL(url),
      });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("decode gagal"));
    };
    img.src = url;
  });
}

function encodeJpeg(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxDim: number,
  quality: number
): Promise<Blob | null> {
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

export async function compressPhoto(input: File): Promise<CompressedPhoto> {
  const originalSize = input.size;
  const fallback: CompressedPhoto = { file: input, originalSize, finalSize: originalSize, compressed: false };
  try {
    let decoded;
    try {
      decoded = await decode(input);
    } catch {
      decoded = await decodeViaImg(input);
    }
    try {
      const { source, width, height } = decoded;
      if (!width || !height) return fallback;

      let best: Blob | null = null;
      // Percobaan 1: skala penuh (maks 1280px), kualitas menurun.
      for (const q of QUALITIES) {
        best = await encodeJpeg(source, width, height, MAX_DIM, q);
        if (!best) return fallback;
        if (best.size <= TARGET_MAX) break;
      }
      // Percobaan 2: masih besar → turunkan skala, ulangi kualitas.
      if (best && best.size > TARGET_MAX) {
        for (const dim of FALLBACK_SCALES) {
          for (const q of QUALITIES) {
            const b = await encodeJpeg(source, width, height, dim, q);
            if (b) best = b;
            if (best && best.size <= TARGET_MAX) break;
          }
          if (best && best.size <= TARGET_MAX) break;
        }
      }
      if (!best) return fallback;
      // Hasil kompresi malah lebih besar dari asli yang sudah kecil → pakai asli.
      if (best.size >= originalSize && originalSize <= TARGET_MAX) return fallback;
      const name = input.name.replace(/\.[^.]+$/, "") + ".jpg";
      const file = new File([best], name, { type: "image/jpeg", lastModified: Date.now() });
      return { file, originalSize, finalSize: file.size, compressed: true };
    } finally {
      decoded.close();
    }
  } catch {
    return fallback;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return (bytes / (1024 * 1024)).toFixed(1).replace(".", ",") + " MB";
  }
  return Math.max(1, Math.round(bytes / 1024)) + " KB";
}

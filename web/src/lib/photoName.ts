/**
 * Nama berkas foto bukti presensi:
 *   "Bukti Presensi {Nama Guru} {YYYY-MM-DD} {HH.mm.ss}.jpg"
 *
 * Waktu pada nama = waktu foto DIAMBIL, bukan waktu unggah:
 * 1. EXIF DateTimeOriginal dari berkas kamera, bila terbaca;
 * 2. selain itu (banyak HP/WebView tidak menulis EXIF) waktu saat foto
 *    dipilih/diambil di aplikasi.
 * Keduanya diperlakukan sebagai jam dinding WIB — jam kamera guru memang
 * jam setempat, dan jam aplikasi diformat dengan zona Asia/Jakarta.
 */

export interface TimeParts {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

const pad = (n: number, l = 2) => String(n).padStart(l, "0");

/** Buang karakter ilegal nama berkas (/\?%*:|"<>) + rapatkan spasi. */
export function sanitizeTeacherName(name: string): string {
  return name
    .replace(/[/\\?%*:|"<>]/g, "")
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildProofPhotoName(teacherName: string, t: TimeParts, ext = "jpg"): string {
  const safe = sanitizeTeacherName(teacherName) || "Guru";
  return `Bukti Presensi ${safe} ${pad(t.y, 4)}-${pad(t.mo)}-${pad(t.d)} ${pad(t.h)}.${pad(t.mi)}.${pad(t.s)}.${ext}`;
}

/** Komponen jam dinding WIB dari sebuah Date (jalur tanpa EXIF). */
export function wibParts(date: Date): TimeParts {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const p: Record<string, number> = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  return {
    y: p.year || 0,
    mo: p.month || 0,
    d: p.day || 0,
    h: (p.hour || 0) % 24,
    mi: p.minute || 0,
    s: p.second || 0,
  };
}

/* ---------- Pembaca EXIF JPEG minimal (tanpa dependensi) ----------
 * Hanya membaca segmen APP1 "Exif" di awal berkas: IFD0 → penunjuk
 * EXIF IFD (0x8769) → DateTimeOriginal (0x9003) / CreateDate (0x9004),
 * dengan DateTime IFD0 (0x0132) sebagai cadangan. Semua akses dibatasi
 * bounds-check; format tak dikenal → null (pemanggil memakai jam aplikasi). */

function parseExifDateText(text: string): TimeParts | null {
  const m = text.match(/(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const t: TimeParts = { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5], s: +m[6] };
  if (t.mo < 1 || t.mo > 12 || t.d < 1 || t.d > 31 || t.h > 23 || t.mi > 59 || t.s > 60) return null;
  return t;
}

interface IfdEntry {
  type: number;
  count: number;
  valueOff: number; // offset byte nilai (sudah absolut terhadap awal DataView)
  inline: number[]; // byte nilai bila muat di kolom 4 byte
}

function readIfd(v: DataView, tiffStart: number, ifdOff: number, le: boolean): Map<number, IfdEntry> {
  const map = new Map<number, IfdEntry>();
  const base = tiffStart + ifdOff;
  if (base + 2 > v.byteLength) return map;
  const u16 = (o: number) => v.getUint16(o, le);
  const u32 = (o: number) => v.getUint32(o, le);
  const count = u16(base);
  for (let i = 0; i < count; i++) {
    const e = base + 2 + i * 12;
    if (e + 12 > v.byteLength) break;
    const tag = u16(e);
    const type = u16(e + 2);
    const cnt = u32(e + 4);
    const typeSize = [0, 1, 1, 2, 4, 8, 1, 2, 4, 8][type] || 1;
    const total = typeSize * cnt;
    let valueOff = e + 8;
    if (total > 4) valueOff = tiffStart + u32(e + 8);
    const inline: number[] = [];
    for (let b = 0; b < Math.min(4, total); b++) inline.push(v.getUint8(e + 8 + b));
    map.set(tag, { type, count: cnt, valueOff, inline });
  }
  return map;
}

function asciiOf(v: DataView, entry: IfdEntry): string {
  let out = "";
  const total = entry.count;
  for (let i = 0; i < total; i++) {
    const off = entry.valueOff + i;
    const code = total <= 4 ? entry.inline[i] : off < v.byteLength ? v.getUint8(off) : 0;
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function longOf(v: DataView, entry: IfdEntry, le: boolean): number | null {
  try {
    if (entry.type === 4 && entry.count >= 1) {
      if (entry.count * 4 <= 4) {
        const b = entry.inline;
        return le ? b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24) : (b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3];
      }
      return v.getUint32(entry.valueOff, le);
    }
    if (entry.type === 3 && entry.count >= 1) {
      const b = entry.inline;
      return le ? b[0] | (b[1] << 8) : (b[0] << 8) | b[1];
    }
  } catch {
    return null;
  }
  return null;
}

function parseTiff(v: DataView, tiffStart: number): TimeParts | null {
  if (tiffStart + 8 > v.byteLength) return null;
  const order = v.getUint16(tiffStart);
  const le = order === 0x4949; // "II"; "MM" = big-endian
  if (!le && order !== 0x4d4d) return null;
  const u32 = (o: number) => v.getUint32(o, le);
  if (v.getUint16(tiffStart + 2, le) !== 42) return null;
  const ifd0 = readIfd(v, tiffStart, u32(tiffStart + 4), le);
  const exifPtr = ifd0.get(0x8769);
  if (exifPtr) {
    const exifOff = longOf(v, exifPtr, le);
    if (exifOff !== null) {
      const exifIfd = readIfd(v, tiffStart, exifOff, le);
      for (const tag of [0x9003, 0x9004]) {
        const e = exifIfd.get(tag);
        if (e && e.type === 2) {
          const t = parseExifDateText(asciiOf(v, e));
          if (t) return t;
        }
      }
    }
  }
  const dt = ifd0.get(0x0132);
  if (dt && dt.type === 2) return parseExifDateText(asciiOf(v, dt));
  return null;
}

/**
 * Nama berkas tampilan dari nilai photo_url tersimpan
 * ('bukti/<nama>' atau 'local:bukti/<nama>') — pola yang sama dengan
 * route /api/foto/[id], dipakai sebagai keterangan di pratinjau foto.
 */
export function photoFileName(photoUrl: string | null | undefined): string {
  if (!photoUrl) return "Foto bukti";
  const base = String(photoUrl).replace(/^local:/, "").split("/").pop();
  return base || "Foto bukti";
}

/** Baca waktu ambil asli dari EXIF JPEG; null bila tidak ada/bukan JPEG. */
export async function readExifCaptureTime(file: File): Promise<TimeParts | null> {
  try {
    // Segmen EXIF selalu dekat awal berkas — cukup baca 256 KB pertama.
    const buf = await file.slice(0, 256 * 1024).arrayBuffer();
    const v = new DataView(buf);
    if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null;
    let off = 2;
    while (off + 4 <= v.byteLength) {
      if (v.getUint8(off) !== 0xff) return null;
      const marker = v.getUint8(off + 1);
      if (marker === 0xda) break; // SOS: data gambar dimulai
      const len = v.getUint16(off + 2);
      if (len < 2) return null;
      if (marker === 0xe1 && off + 10 <= v.byteLength && v.getUint32(off + 4) === 0x45786966) {
        return parseTiff(v, off + 10);
      }
      off += 2 + len;
    }
    return null;
  } catch {
    return null;
  }
}

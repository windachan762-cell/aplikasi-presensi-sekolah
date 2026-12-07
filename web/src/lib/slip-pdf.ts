import PDFDocument from "pdfkit";
import { promises as fs } from "fs";
import path from "path";
import { queryOne } from "./db";
import { readLogo } from "./blob";
import { gambarTtdUntukGuru, KOTAK_TTD } from "./ttd-server";
import { rp, tanggalWaktuWIB } from "./format";
import type { SlipData } from "./slip-server";

/**
 * Pembangkit PDF SLIP GAJI — pdfkit (JavaScript murni, tanpa biner
 * natif) agar terbukti jalan di runtime Node Vercel.
 *
 * Tata letak meniru dokumen resmi sekolah (arah desain yang disetujui
 * user, contoh di your_files/slip-gaji-contoh): kepala surat resmi
 * (logo + nama yayasan + garis), judul & periode terpusat, blok
 * identitas dua kolom bergaris rambut, tabel sesi berkepala hijau
 * dengan baris selang-seling & angka rata kanan, blok total
 * menonjol diapit garis, baris Terbilang, dua blok tanda tangan, dan
 * footer waktu cetak WIB + nomor halaman di setiap halaman. Satu
 * warna aksen saja (hijau tema aplikasi), tanpa ornamen/gradasi.
 * Data & angka 100% dari buildSlipData — berkas ini hanya menggambar.
 */

const TEAL = "#0D6E5C";
const TEAL_DEEP = "#005143";
const INK = "#14201C";
const MUTED = "#5B6B66";
const LINE = "#C9D4D0";
const HAIR = "#DDE6E1";
const SHADE = "#EFF6F3";

const MARGIN = 42;
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const CONTENT_W = PAGE_W - MARGIN * 2;
/** Batas bawah isi — di bawahnya khusus footer dua baris. */
const BOTTOM = PAGE_H - 46;

/** Angka polos berkelompok untuk kolom tabel (tanpa awalan Rp). */
const angka = (n: number) => Math.round(n).toLocaleString("id-ID");

/** Dimensi piksel gambar PNG (IHDR) / JPEG (penanda SOF) dari header
 *  berkas — untuk menghitung skala pas-kotak gambar TTD tanpa
 *  bergantung pada API pdfkit yang tidak ada di typing-nya. */
function dimensiGambar(data: Buffer): { w: number; h: number } | null {
  // PNG: tanda tangan 8 byte, lebar/tinggi uint32 BE di offset 16/20.
  if (
    data.length > 24 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47
  ) {
    return { w: data.readUInt32BE(16), h: data.readUInt32BE(20) };
  }
  // JPEG: telusuri penanda sampai SOF0/SOF2 (0xC0/0xC2).
  if (data.length > 4 && data[0] === 0xff && data[1] === 0xd8) {
    let off = 2;
    while (off + 9 < data.length) {
      if (data[off] !== 0xff) {
        off++;
        continue;
      }
      const marker = data[off + 1];
      if (marker === 0xc0 || marker === 0xc2) {
        return {
          h: data.readUInt16BE(off + 5),
          w: data.readUInt16BE(off + 7),
        };
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        off += 2;
        continue;
      }
      const len = data.readUInt16BE(off + 2);
      if (len < 2) return null;
      off += 2 + len;
    }
  }
  return null;
}

/* ---------- Terbilang (bahasa Indonesia) ---------- */
const SATUAN = [
  "", "satu", "dua", "tiga", "empat", "lima", "enam",
  "tujuh", "delapan", "sembilan", "sepuluh", "sebelas",
];
function terbilangMentah(n: number): string {
  if (n < 12) return SATUAN[n];
  if (n < 20) return terbilangMentah(n - 10) + " belas";
  if (n < 100) return terbilangMentah(Math.floor(n / 10)) + " puluh " + terbilangMentah(n % 10);
  if (n < 200) return "seratus " + terbilangMentah(n - 100);
  if (n < 1000) return terbilangMentah(Math.floor(n / 100)) + " ratus " + terbilangMentah(n % 100);
  if (n < 2000) return "seribu " + terbilangMentah(n - 1000);
  if (n < 1_000_000) return terbilangMentah(Math.floor(n / 1000)) + " ribu " + terbilangMentah(n % 1000);
  if (n < 1_000_000_000) return terbilangMentah(Math.floor(n / 1e6)) + " juta " + terbilangMentah(n % 1e6);
  if (n < 1_000_000_000_000) return terbilangMentah(Math.floor(n / 1e9)) + " miliar " + terbilangMentah(n % 1e9);
  return terbilangMentah(Math.floor(n / 1e12)) + " triliun " + terbilangMentah(n % 1e12);
}
/** "Dua ratus lima puluh ribu" dari 250000 (huruf pertama kapital). */
export function terbilang(n: number): string {
  const negatif = n < 0;
  const kata = terbilangMentah(Math.floor(Math.abs(n))).replace(/\s+/g, " ").trim();
  const hasil = (negatif ? "minus " : "") + (kata || "nol");
  return hasil.charAt(0).toUpperCase() + hasil.slice(1);
}

/** Kolom tabel: No | Tanggal | Jam | Mapel & Keterangan | Jenis | JP | Tarif | Jumlah */
const COLS: { title: string; w: number; align: "left" | "right" | "center" }[] = [
  { title: "No", w: 24, align: "center" },
  { title: "Tanggal", w: 72, align: "left" },
  { title: "Jam Mengajar", w: 74, align: "center" },
  {
    title: "Mapel & Keterangan",
    w: CONTENT_W - (24 + 72 + 74 + 50 + 24 + 54 + 60),
    align: "left",
  },
  { title: "Jenis", w: 50, align: "center" },
  { title: "JP", w: 24, align: "center" },
  { title: "Tarif", w: 54, align: "right" },
  { title: "Jumlah", w: 60, align: "right" },
];
const MAPEL_COL = 3;

/** Logo aktif (settings.logo_path) atau logo bawaan — hanya PNG/JPEG
 *  yang bisa disematkan pdfkit; format lain dilewati dengan anggun. */
async function muatLogo(): Promise<Buffer | null> {
  try {
    const row = await queryOne("SELECT value FROM settings WHERE key = 'logo_path'");
    if (row?.value) {
      const logo = await readLogo(String(row.value));
      if (logo && (logo.contentType === "image/png" || logo.contentType === "image/jpeg")) {
        return logo.data;
      }
      if (logo) return null; // logo kustom non-raster: jangan pakai bawaan
    }
  } catch {
    /* lanjut ke logo bawaan */
  }
  try {
    return await fs.readFile(path.join(process.cwd(), "public", "logo-sekolah.png"));
  } catch {
    return null;
  }
}

export async function buatPdfSlip(slip: SlipData): Promise<Buffer> {
  const logo = await muatLogo();
  // Gambar TTD kedua slot tanda tangan — diambil lewat helper
  // TERPUSAT lib/ttd-server.ts (resolusi akun guru di sana, bukan di
  // berkas ini). null = pemiliknya belum punya TTD → ruang tanda
  // tangan dibiarkan kosong persis seperti sebelumnya.
  const [ttdPenerima, ttdPenanda] = await Promise.all([
    gambarTtdUntukGuru(slip.guru.id).catch(() => null),
    slip.penandaTangan.teacherId
      ? gambarTtdUntukGuru(slip.penandaTangan.teacherId).catch(() => null)
      : Promise.resolve(null),
  ]);
  const doc = new PDFDocument({
    size: "A4",
    // Margin bawah 0: seluruh batas bawah diatur manual lewat BOTTOM,
    // dan footer dua baris digambar di zona margin bawah — dengan
    // margin bawah bawaan, pdfkit memicu halaman baru saat teks
    // footer digambar melewati batas alirnya (footer tumpah ke
    // halaman kosong).
    margins: { top: MARGIN, bottom: 0, left: MARGIN, right: MARGIN },
    bufferPages: true,
    info: {
      Title: `Slip Gaji ${slip.guru.full_name} — ${slip.periodeLabel}`,
      Author: slip.settings.nama_yayasan,
    },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
  });

  const x0 = MARGIN;
  const xEnd = PAGE_W - MARGIN;
  let y = MARGIN;

  /* ---------- Kepala surat ---------- */
  let textX = x0;
  if (logo) {
    try {
      doc.image(logo, x0, y, { height: 50 });
      textX = x0 + 62;
    } catch {
      textX = x0;
    }
  }
  doc.fillColor(INK).font("Helvetica-Bold").fontSize(13);
  doc.text(slip.settings.nama_yayasan, textX, y + 4, { width: xEnd - textX });
  doc.fillColor(MUTED).font("Helvetica").fontSize(9.5);
  doc.text("Aplikasi Presensi & Gaji Guru", textX, doc.y + 2, { width: xEnd - textX });
  y = Math.max(doc.y + 8, y + 58);
  doc.strokeColor(TEAL).lineWidth(1.6).moveTo(x0, y).lineTo(xEnd, y).stroke();
  y += 13;

  /* ---------- Judul & periode ---------- */
  doc.fillColor(TEAL_DEEP).font("Helvetica-Bold").fontSize(16);
  doc.text("SLIP GAJI GURU", x0, y, { width: CONTENT_W, align: "center" });
  doc.fillColor(MUTED).font("Helvetica").fontSize(10.5);
  doc.text(
    `Periode ${slip.modeLabel} — ${slip.periodeLabel}`,
    x0,
    doc.y + 1,
    { width: CONTENT_W, align: "center" }
  );
  y = doc.y + 12;

  /* ---------- Identitas guru (dua kolom, garis rambut) ---------- */
  const halfW = (CONTENT_W - 18) / 2;
  const colX = [x0, x0 + halfW + 18];
  const LABEL_W = 80;
  const identitas: [string, string][][] = [
    [
      ["Nama Guru", slip.guru.full_name],
      ["Periode", slip.periodeLabel],
    ],
    [
      ["Jabatan", slip.guru.jabatan.length ? slip.guru.jabatan.join(", ") : "—"],
      ["Tanggal Cetak", slip.tanggalCetak],
    ],
    [
      ["Mapel Ajar", slip.guru.mapel.length ? slip.guru.mapel.join(" · ") : "—"],
      ["Tarif per JP", rp(slip.tarif)],
    ],
  ];
  doc.fontSize(9.5);
  for (const row of identitas) {
    let rowH = 13;
    for (let c = 0; c < 2; c++) {
      doc.font("Helvetica-Bold");
      rowH = Math.max(
        rowH,
        doc.heightOfString(row[c][1], { width: halfW - LABEL_W - 4 }) + 1
      );
    }
    for (let c = 0; c < 2; c++) {
      doc.fillColor(MUTED).font("Helvetica").fontSize(9.5);
      doc.text(row[c][0], colX[c], y, { width: LABEL_W, lineBreak: false });
      doc.fillColor(INK).font("Helvetica-Bold").fontSize(9.5);
      doc.text(row[c][1], colX[c] + LABEL_W + 4, y, { width: halfW - LABEL_W - 4 });
      doc
        .strokeColor(HAIR)
        .lineWidth(0.5)
        .moveTo(colX[c], y + rowH + 3)
        .lineTo(colX[c] + halfW, y + rowH + 3)
        .stroke();
    }
    y += rowH + 7;
  }
  y += 5;

  /* ---------- Tabel sesi ---------- */
  const headerRow = (yy: number) => {
    doc.rect(x0, yy, CONTENT_W, 21).fill(TEAL);
    doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(8.5);
    let cx = x0;
    for (const col of COLS) {
      doc.text(col.title, cx + 3, yy + 6.5, {
        width: col.w - 6,
        align: "center",
        lineBreak: false,
      });
      cx += col.w;
    }
    return yy + 21;
  };

  const gridRow = (yy: number, rowH: number) => {
    doc.strokeColor(LINE).lineWidth(0.5);
    let cx = x0;
    for (const col of COLS) {
      doc.moveTo(cx, yy).lineTo(cx, yy + rowH).stroke();
      cx += col.w;
    }
    doc.moveTo(xEnd, yy).lineTo(xEnd, yy + rowH).stroke();
    doc.moveTo(x0, yy + rowH).lineTo(xEnd, yy + rowH).stroke();
  };

  y = headerRow(y);

  if (slip.rows.length === 0) {
    const rowH = 28;
    doc.fillColor(MUTED).font("Helvetica-Oblique").fontSize(9.5);
    doc.text(
      "Belum ada sesi yang disetujui (Di-ACC) pada periode ini.",
      x0 + 4,
      y + 9,
      { width: CONTENT_W - 8, align: "center" }
    );
    gridRow(y, rowH);
    y += rowH;
  }

  slip.rows.forEach((r, idx) => {
    // Tinggi baris: sel tertinggi menentukan (kolom Mapel dua lapis:
    // nama mapel tebal + keterangan kecil di bawahnya).
    doc.font("Helvetica-Bold").fontSize(8.5);
    const hMapel = doc.heightOfString(r.mapel, { width: COLS[MAPEL_COL].w - 8 });
    doc.font("Helvetica").fontSize(7.8);
    const hKet = r.keterangan
      ? doc.heightOfString(r.keterangan, { width: COLS[MAPEL_COL].w - 8 })
      : 0;
    doc.font("Helvetica").fontSize(8.5);
    const hTgl = doc.heightOfString(r.tanggalLabel, { width: COLS[1].w - 8 });
    const rowH = Math.max(hMapel + (hKet ? hKet + 1.5 : 0), hTgl, 11) + 10;

    if (y + rowH > BOTTOM) {
      doc.addPage();
      y = MARGIN;
      doc.fillColor(MUTED).font("Helvetica").fontSize(9);
      doc.text(`Slip Gaji Guru — ${slip.guru.full_name} (lanjutan)`, x0, y, {
        width: CONTENT_W,
      });
      y = doc.y + 6;
      y = headerRow(y);
    }
    if (idx % 2 === 1) doc.rect(x0, y, CONTENT_W, rowH).fill(SHADE);

    const cells: { text: string; bold?: boolean }[] = [
      { text: String(idx + 1) },
      { text: r.tanggalLabel },
      { text: r.jamLabel },
      { text: r.mapel, bold: true },
      { text: r.jenis === "piket" ? "Piket" : "Mengajar" },
      { text: String(r.jpDihitung) },
      { text: angka(r.tarif) },
      { text: angka(r.jumlah), bold: true },
    ];
    let cx = x0;
    cells.forEach((cell, i) => {
      doc
        .fillColor(INK)
        .font(cell.bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(8.5)
        .text(cell.text, cx + 4, y + 5, {
          width: COLS[i].w - 8,
          align: COLS[i].align,
        });
      cx += COLS[i].w;
    });
    if (r.keterangan) {
      const mapelX = x0 + COLS.slice(0, MAPEL_COL).reduce((s, c) => s + c.w, 0);
      doc.fillColor(MUTED).font("Helvetica").fontSize(7.8);
      doc.text(r.keterangan, mapelX + 4, y + 5 + hMapel + 1.5, {
        width: COLS[MAPEL_COL].w - 8,
      });
    }
    gridRow(y, rowH);
    y += rowH;
  });
  y += 16;

  /* ---------- Ringkasan & total ---------- */
  // Tinggi blok ringkasan kini berubah-ubah mengikuti jumlah entri
  // penyesuaian — label tiap entri (arah + alasan menyatu) bisa
  // panjang dan membungkus ke beberapa baris, jadi tingginya diukur
  // dari heightOfString label pada lebar label sebenarnya —
  // perkirakan dulu agar blok tidak terpotong di kaki halaman.
  const ADJ_LABEL_W = CONTENT_W - 150;
  const adjLabelH = (label: string) => {
    doc.font("Helvetica").fontSize(10);
    return doc.heightOfString(label, { width: ADJ_LABEL_W });
  };
  const estRingkasan =
    16 * 2 + // honor mengajar + piket
    (slip.mode !== "harian"
      ? 16 + // tunjangan jabatan
        slip.penyesuaian.reduce((s, e) => s + adjLabelH(e.label) + 6, 0)
      : 0) +
    30 + // garis + TOTAL
    20 + // terbilang
    (slip.mode === "harian" ? 14 : 0);
  if (y + estRingkasan > BOTTOM) {
    doc.addPage();
    y = MARGIN;
  }
  const sumRow = (label: string, value: string, bold = false, size = 10) => {
    doc.fillColor(INK).font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size);
    doc.text(label, x0, y, { width: CONTENT_W - 140, lineBreak: false });
    doc.text(value, xEnd - 140, y, { width: 140, align: "right", lineBreak: false });
    y += size + 6;
  };
  sumRow(`Honor Mengajar — ${slip.jpMengajar} JP`, rp(slip.honorMengajar));
  sumRow(`Honor Guru Piket — ${slip.jpPiket} JP`, rp(slip.honorPiket));
  if (slip.mode !== "harian") {
    sumRow("Tunjangan Jabatan", rp(slip.tunjangan));
    // Penyesuaian dirinci PER ENTRI (nama jenis + tanda arah +
    // jumlah + alasan), bukan lagi dua baris agregat Bonus/
    // Potongan. Urutan dari buildSlipData: penambah dulu, lalu
    // pengurang. Tanda minus memakai hyphen ASCII (glyph aman di
    // font standar pdfkit — pelajaran perbaikan sebelumnya).
    for (const e of slip.penyesuaian) {
      // Label = arah + alasan menyatu (e.label dari buildSlipData);
      // tidak ada lagi sub-teks "Alasan: ..." terpisah. Label digambar
      // dengan pembungkusan kata dan y maju sesuai tinggi sebenarnya.
      doc.fillColor(INK).font("Helvetica").fontSize(10);
      const hLabel = adjLabelH(e.label);
      doc.text(e.label, x0, y, { width: ADJ_LABEL_W });
      doc.text(`${e.direction === "kurang" ? "-" : "+"} ${rp(e.amount)}`, xEnd - 140, y, {
        width: 140,
        align: "right",
        lineBreak: false,
      });
      y += hLabel + 6;
    }
  }
  y += 1;
  doc.strokeColor(TEAL).lineWidth(1.1).moveTo(x0, y).lineTo(xEnd, y).stroke();
  y += 5;
  sumRow("TOTAL DITERIMA", rp(slip.totalDiterima), true, 11.5);
  doc.strokeColor(TEAL).lineWidth(1.1).moveTo(x0, y - 3).lineTo(xEnd, y - 3).stroke();
  y += 4;
  doc.fillColor(INK).font("Helvetica-Oblique").fontSize(9.5);
  doc.text(`Terbilang: ${terbilang(slip.totalDiterima)} rupiah.`, x0, y, {
    width: CONTENT_W,
  });
  y = doc.y + 2;
  if (slip.mode === "harian") {
    doc.fillColor(MUTED).font("Helvetica-Oblique").fontSize(8.5);
    doc.text(
      "Slip harian: bonus, potongan, dan tunjangan jabatan dihitung pada slip bulanan.",
      x0,
      y,
      { width: CONTENT_W }
    );
    y = doc.y + 2;
  }
  y += 24;

  /* ---------- Tanda tangan ---------- */
  if (y + 108 > BOTTOM) {
    doc.addPage();
    y = MARGIN;
  }
  const signW = 215;
  const leftX = x0;
  const rightX = xEnd - signW;
  doc.fillColor(INK).font("Helvetica").fontSize(10);
  doc.text("Guru Penerima,", leftX, y, { width: signW });
  doc.text(`${slip.settings.kota_ttd}, ${slip.tanggalCetak}`, rightX, y, {
    width: signW,
  });
  doc.text(slip.penandaTangan.label, rightX, doc.y + 1, { width: signW });
  const nameY = y + 76;
  // Gambar TTD (bila pemilik slot punya): diskalakan MASUK ke kotak
  // baku KOTAK_TTD — rasio asli dijaga (tidak gepeng), tidak meluber
  // keluar kotak, RATA BAWAH tepat di atas nama, berjangkar di tepi
  // kiri kolomnya agar posisinya konsisten antar slip. Gambar sudah
  // terpangkas ke batas goresan sejak dibuat di papan gambar.
  const gambarTtd = (img: Buffer | null, x: number) => {
    if (!img) return;
    try {
      // Dimensi asli gambar dibaca dari header berkas (PNG IHDR /
      // JPEG SOF) — openImage pdfkit tidak tersedia di typing-nya.
      const dim = dimensiGambar(img);
      if (!dim) return;
      const skala = Math.min(
        KOTAK_TTD.lebar / dim.w,
        KOTAK_TTD.tinggi / dim.h
      );
      const w = dim.w * skala;
      const h = dim.h * skala;
      doc.image(img, x, nameY - 6 - h, { width: w, height: h });
    } catch {
      /* berkas TTD rusak — biarkan ruang tanda tangan kosong */
    }
  };
  gambarTtd(ttdPenerima, leftX);
  gambarTtd(ttdPenanda, rightX);
  doc.font("Helvetica-Bold").fontSize(10.5);
  doc.text(slip.guru.full_name, leftX, nameY, { width: signW });
  doc.text(slip.penandaTangan.nama, rightX, nameY, { width: signW });

  /* ---------- Footer semua halaman ---------- */
  const cetak = tanggalWaktuWIB(new Date().toISOString());
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    doc
      .strokeColor(HAIR)
      .lineWidth(0.5)
      .moveTo(x0, PAGE_H - 38)
      .lineTo(xEnd, PAGE_H - 38)
      .stroke();
    doc.fillColor(MUTED).font("Helvetica").fontSize(7.5);
    doc.text(
      "Slip gaji ini dibuat otomatis oleh aplikasi Presensi & Gaji Guru · Hanya sesi berstatus Di-ACC yang tercantum dan dihitung.",
      MARGIN,
      PAGE_H - 33,
      { width: CONTENT_W, align: "center", lineBreak: false }
    );
    doc.text(
      `Dicetak ${cetak} WIB · Halaman ${i + 1} dari ${range.count}`,
      MARGIN,
      PAGE_H - 22,
      { width: CONTENT_W, align: "center", lineBreak: false }
    );
  }
  doc.end();
  return done;
}

"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { apiGet } from "@/lib/api";
import { NavIcon } from "@/components/Shell";
import Petunjuk from "@/components/Petunjuk";
import { useProfile } from "@/lib/useProfile";
import { NAMA_BULAN, periodeSekarangWIB, tanggalPanjang } from "@/lib/format";
import PeriodePicker, {
  kunciPeriodeBawaan,
  labelModePeriode,
  PeriodeBelumMulaiNote,
  periodeDariKonteks,
  PeriodeKonteksError,
  usePeriodeKonteksState,
} from "@/components/PeriodePicker";
import { hariIniWIB } from "@/lib/selesai";

const PdfPreviewModal = dynamic(() => import("@/components/PdfPreviewModal"), {
  ssr: false,
});

/**
 * SLIP GAJI PER GURU (admin) — pilih guru + jenis periode (harian /
 * periode gajian), lalu PRATINJAU membuka berkas PDF ASLI dalam
 * popup layar penuh (pdf.js, pas lebar, bisa diperbesar & digeser)
 * atau UNDUH PDF-nya langsung. Hanya sesi Di-ACC yang masuk slip
 * (dokumen bayar). Pemilih "Periode Gajian" mengikuti MODE GAJIAN
 * aktif (bulan kalender / blok 14 hari) dari penyelesai terpusat.
 * PDF dibangkitkan server dari /api/admin/slip/pdf dengan pembangun
 * data yang sama untuk semua pemakai.
 */

interface TeacherDir {
  id: string;
  full_name: string;
  mapel: string[];
}

export default function SlipGuruPage() {
  const { configured } = useProfile({ requireAdmin: true });
  const now = periodeSekarangWIB();
  const ctxState = usePeriodeKonteksState();
  const ctx = ctxState.ctx;
  const [teachers, setTeachers] = useState<TeacherDir[]>([]);
  const [teacherId, setTeacherId] = useState("");
  const [mode, setMode] = useState<"harian" | "periode" | "bulanan">("periode");
  const [bulan, setBulan] = useState(now.monthIdx0);
  const [tahun, setTahun] = useState(now.year);
  const [tanggal, setTanggal] = useState(hariIniWIB());
  const [kunci, setKunci] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);

  // Periode awal = periode gajian berjalan (konteks server), kecuali
  // praseleksi dari tautan di bawah memilih periode lain.
  useEffect(() => {
    if (ctx && !kunci) setKunci(kunciPeriodeBawaan(ctx));
  }, [ctx, kunci]);

  // Praseleksi dari ?guru=&mode=&periode=&bulan=&tahun=&tanggal=
  // (tautan dari Data Guru, Honor & Rekap). mode=bulanan adalah slip
  // BULAN KALENDER yang sesungguhnya (didukung endpoint di kedua
  // mode gajian) — JANGAN diterjemahkan menjadi kunci periode:
  // kunci "yyyy-mm" ditolak 400 pada mode Per 2 Minggu (temuan
  // audit 2026-12-07, jalur Rekap Bulanan → Slip).
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get("mode") === "harian") setMode("harian");
      if (q.get("mode") === "periode") setMode("periode");
      if (q.get("mode") === "bulanan") setMode("bulanan");
      if (q.get("tanggal")) setTanggal(q.get("tanggal") as string);
      const pk = q.get("periode");
      if (pk) setKunci(pk);
      const b = Number(q.get("bulan"));
      const t = Number(q.get("tahun"));
      if (b >= 1 && b <= 12) setBulan(b - 1);
      if (t >= 2000 && t <= 2100) setTahun(t);
      const g = q.get("guru");
      if (g) setTeacherId(g);
    } catch {
      /* abaikan */
    }
  }, []);

  useEffect(() => {
    if (!configured) return;
    apiGet<{ teachers: TeacherDir[] }>("/api/admin/riwayat")
      .then((d) => {
        setTeachers(d.teachers);
        setTeacherId((cur) => cur || d.teachers[0]?.id || "");
      })
      .catch(() => setTeachers([]));
  }, [configured]);

  const pdfParams = new URLSearchParams({ teacher_id: teacherId, mode });
  if (mode === "harian") pdfParams.set("tanggal", tanggal);
  else if (mode === "bulanan") {
    pdfParams.set("bulan", String(bulan + 1));
    pdfParams.set("tahun", String(tahun));
  } else if (kunci) pdfParams.set("periode", kunci);
  const pdfUrl = `/api/admin/slip/pdf?${pdfParams.toString()}`;
  const guruPilihan = teachers.find((t) => t.id === teacherId);
  const periodeLabel =
    mode === "bulanan"
      ? `${NAMA_BULAN[bulan]} ${tahun}`
      : (ctx && kunci ? periodeDariKonteks(ctx, kunci)?.label : null) ||
        `${NAMA_BULAN[now.monthIdx0]} ${now.year}`;
  const siap =
    Boolean(teacherId) &&
    (mode === "harian" || mode === "bulanan" || Boolean(kunci));

  return (
    <>
      <div className="card">
        <h2>Slip Gaji Guru</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Pratinjau atau unduh slip gaji seorang guru sebagai PDF. Hanya sesi
          berstatus <b>Di-ACC</b> yang masuk slip — presensi menunggu/ditolak tidak tampil.
        </p>
        <div className="grid2">
          <div>
            <label htmlFor="slip-guru">Guru</label>
            <select id="slip-guru" value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              {teachers.length === 0 && <option value="">— memuat daftar guru —</option>}
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>{t.full_name}</option>
              ))}
            </select>
          </div>
          <div>
            <label>Jenis periode</label>
            <div className="seg-row" role="group" aria-label="Jenis periode slip">
              <button
                type="button"
                className={mode === "harian" ? "seg-btn active" : "seg-btn"}
                aria-pressed={mode === "harian"}
                onClick={() => setMode("harian")}
              >
                Harian
              </button>
              <button
                type="button"
                className={mode === "periode" ? "seg-btn active" : "seg-btn"}
                aria-pressed={mode === "periode"}
                onClick={() => setMode("periode")}
              >
                {labelModePeriode(ctx)}
              </button>
              <button
                type="button"
                className={mode === "bulanan" ? "seg-btn active" : "seg-btn"}
                aria-pressed={mode === "bulanan"}
                onClick={() => setMode("bulanan")}
              >
                Bulanan
              </button>
            </div>
          </div>
        </div>
        {mode === "harian" ? (
          <div className="grid2">
            <div>
              <label htmlFor="slip-tanggal">Tanggal</label>
              <input
                id="slip-tanggal"
                type="date"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
              />
            </div>
          </div>
        ) : mode === "bulanan" ? (
          <div className="grid2">
            <div>
              <label htmlFor="slip-bulan">Bulan</label>
              <select id="slip-bulan" value={bulan} onChange={(e) => setBulan(Number(e.target.value))}>
                {NAMA_BULAN.map((b, i) => (
                  <option key={b} value={i}>{b}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="slip-tahun">Tahun</label>
              <input id="slip-tahun" type="number" value={tahun} onChange={(e) => setTahun(Number(e.target.value))} />
            </div>
          </div>
        ) : (
          <div className="grid2">
            <div>
              <label htmlFor="slip-periode">Periode {labelModePeriode(ctx)}</label>
              {ctx ? (
                <PeriodePicker
                  id="slip-periode"
                  ctx={ctx}
                  value={kunci || kunciPeriodeBawaan(ctx)}
                  onChange={setKunci}
                />
              ) : (
                <p className="muted">Memuat daftar periode…</p>
              )}
            </div>
          </div>
        )}
        <PeriodeBelumMulaiNote ctx={ctx} />
        <PeriodeKonteksError state={ctxState} />
        <div className="actions" style={{ marginTop: 14 }}>
          <button
            type="button"
            className="btn"
            disabled={!siap}
            onClick={() => setPreviewOpen(true)}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <NavIcon name="eye" size={18} /> Pratinjau
            </span>
          </button>
          <a
            className={`btn gold${!siap ? " disabled" : ""}`}
            href={siap ? pdfUrl : undefined}
            aria-disabled={!siap}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <NavIcon name="download" size={18} /> Unduh PDF
            </span>
          </a>
        </div>
        <Petunjuk
          steps={[
            <>
              <b>Pratinjau</b> membuka berkas PDF aslinya dalam popup layar penuh —
              tampil pas lebar, bisa diperbesar lalu digeser untuk membaca kolom
              mana pun.
            </>,
            <>
              Slip memuat <b>hanya sesi Di-ACC</b> pada periode dipilih, dengan JP hasil
              hitungan durasi nyata &amp; toleransi (lihat Keterangan tiap baris).
            </>,
            <>
              <b>Bonus, potongan, dan tunjangan jabatan</b> masuk slip{" "}
              <b>periode gajian</b> (penuh per periode); slip harian memuat honor
              sesi hari itu saja.
            </>,
            <>
              Nama penanda tangan mengikuti guru pemegang jabatan <b>Kepala Sekolah</b>{" "}
              bila ada; bila belum ada, memakai nama pada pengaturan dokumen.
            </>,
          ]}
        />
      </div>

      {previewOpen && (
        <PdfPreviewModal
          url={pdfUrl}
          title={`Slip Gaji — ${guruPilihan?.full_name || "Guru"} · ${
            mode === "harian" ? tanggalPanjang(tanggal) : periodeLabel
          }`}
          onClose={() => setPreviewOpen(false)}
        />
      )}
    </>
  );
}

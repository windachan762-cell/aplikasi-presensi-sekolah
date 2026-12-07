"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { NavIcon } from "@/components/Shell";
import Petunjuk from "@/components/Petunjuk";
import PeriodePicker, {
  kunciPeriodeBawaan,
  labelModePeriode,
  PeriodeBelumMulaiNote,
  periodeDariKonteks,
  PeriodeKonteksError,
  usePeriodeKonteksState,
} from "@/components/PeriodePicker";
import { useProfile } from "@/lib/useProfile";
import { NAMA_BULAN, periodeSekarangWIB, tanggalPanjang } from "@/lib/format";
import { periodeDuaMingguanUntukTanggal } from "@/lib/periode";
import { hariIniWIB } from "@/lib/selesai";

const PdfPreviewModal = dynamic(() => import("@/components/PdfPreviewModal"), {
  ssr: false,
});

/**
 * SLIP GAJI SAYA (guru) — slip gaji milik guru yang sedang masuk,
 * memakai pembangun data & PDF yang sama dengan slip admin (format
 * dan isi identik). Pilih periode Harian | Periode Gajian (mengikuti
 * MODE GAJIAN aktif: bulan kalender / blok 14 hari), PRATINJAU
 * membuka berkas PDF aslinya dalam popup layar penuh, atau UNDUH
 * PDF. Server memaksa cakupan ke data guru pemanggil — halaman ini
 * bahkan tidak mengirim identitas guru apa pun.
 */
export default function SlipGajiSayaPage() {
  const { profile, configured } = useProfile({ requireTeach: true });
  const now = periodeSekarangWIB();
  const ctxState = usePeriodeKonteksState();
  const ctx = ctxState.ctx;
  const [mode, setMode] = useState<"harian" | "periode">("periode");
  const [tanggal, setTanggal] = useState(hariIniWIB());
  const [kunci, setKunci] = useState("");
  // Parameter lama bulan/tahun dari tautan: konversinya bergantung
  // mode gajian aktif (konteks server), jadi disimpan dulu dan
  // diterjemahkan saat ctx tiba — menyusun kunci "yyyy-mm" mentah
  // ditolak 400 pada mode Per 2 Minggu.
  const [pendingBulan, setPendingBulan] = useState<{ b: number; t: number } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Periode awal = periode gajian berjalan, kecuali praseleksi dari
  // tautan (?mode=periode&periode= / parameter lama bulan & tahun).
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get("mode") === "harian") setMode("harian");
      const pk = q.get("periode");
      if (pk) {
        setMode("periode");
        setKunci(pk);
        return;
      }
      const b = Number(q.get("bulan"));
      const t = Number(q.get("tahun"));
      if (b >= 1 && b <= 12 && t >= 2000 && t <= 2100) {
        setMode("periode");
        setPendingBulan({ b, t });
      }
    } catch {
      /* abaikan */
    }
  }, []);
  useEffect(() => {
    if (ctx && !kunci) setKunci(kunciPeriodeBawaan(ctx));
  }, [ctx, kunci]);
  // Terjemahkan bulan/tahun warisan begitu konteks tiba: mode
  // Bulanan → kunci bulan itu; mode Per 2 Minggu → blok yang memuat
  // tanggal 1 bulan itu (atau periode pertama bila tanggal 1 masih
  // sebelum jangkar).
  useEffect(() => {
    if (!ctx || !pendingBulan) return;
    const { b, t } = pendingBulan;
    if (ctx.mode === "dua_mingguan") {
      const p = periodeDuaMingguanUntukTanggal(
        ctx.anchor,
        `${t}-${String(b).padStart(2, "0")}-01`
      );
      setKunci(p ? p.kunci : ctx.pertama.kunci);
    } else {
      setKunci(`${t}-${String(b).padStart(2, "0")}`);
    }
    setPendingBulan(null);
  }, [ctx, pendingBulan]);

  const pdfParams = new URLSearchParams({ mode });
  if (mode === "harian") pdfParams.set("tanggal", tanggal);
  else if (kunci) pdfParams.set("periode", kunci);
  const pdfUrl = `/api/guru/slip/pdf?${pdfParams.toString()}`;
  const periodeLabel =
    (ctx && kunci ? periodeDariKonteks(ctx, kunci)?.label : null) ||
    `${NAMA_BULAN[now.monthIdx0]} ${now.year}`;
  const siap = Boolean(configured && profile) && (mode === "harian" || Boolean(kunci));

  return (
    <>
      <div className="card">
        <h2>Slip Gaji Saya</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Slip gaji resmi milik Anda — formatnya sama persis dengan slip yang
          diterbitkan admin. Hanya sesi berstatus <b>Di-ACC</b> yang masuk slip;
          presensi menunggu/ditolak tidak tampil.
        </p>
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
          </div>
        </div>
        {mode === "harian" ? (
          <div className="grid2" style={{ marginTop: 12 }}>
            <div>
              <label htmlFor="guru-slip-tanggal">Tanggal</label>
              <input
                id="guru-slip-tanggal"
                type="date"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
              />
            </div>
          </div>
        ) : (
          <div className="grid2" style={{ marginTop: 12 }}>
            <div>
              <label htmlFor="guru-slip-periode">Periode {labelModePeriode(ctx)}</label>
              {ctx ? (
                <PeriodePicker
                  id="guru-slip-periode"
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
              tampil pas lebar, bisa diperbesar lalu digeser.
            </>,
            <>
              <b>Bonus, potongan, dan tunjangan jabatan</b> masuk slip{" "}
              <b>periode gajian</b> (penuh per periode); slip harian memuat honor
              sesi hari itu saja.
            </>,
            <>
              Bila ada sesi yang belum tampil, kemungkinan presensinya masih{" "}
              <b>menunggu verifikasi</b> admin.
            </>,
          ]}
        />
      </div>

      {previewOpen && (
        <PdfPreviewModal
          url={pdfUrl}
          title={`Slip Gaji — ${profile?.full_name || "Saya"} · ${
            mode === "harian" ? tanggalPanjang(tanggal) : periodeLabel
          }`}
          onClose={() => setPreviewOpen(false)}
        />
      )}
    </>
  );
}

"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { LoadError, SkeletonTable } from "@/components/Loading";
import AdjRincianSheet from "@/components/AdjRincianSheet";
import PeriodePicker, {
  kunciPeriodeBawaan,
  labelModePeriode,
  PeriodeBelumMulaiNote,
  periodeDariKonteks,
  PeriodeKonteksError,
  usePeriodeKonteksState,
} from "@/components/PeriodePicker";
import { useProfile } from "@/lib/useProfile";
import { computeHonor, type HonorSummary } from "@/lib/honor";
import { rp } from "@/lib/format";

export default function SlipHonorPage() {
  const { profile, access, configured } = useProfile({ requireTeach: true });
  const ctxState = usePeriodeKonteksState();
  const ctx = ctxState.ctx;
  const [kunci, setKunci] = useState("");
  const [h, setH] = useState<HonorSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadKey, setLoadKey] = useState(0);
  const [sheet, setSheet] = useState<"bonus" | "potongan" | null>(null);

  // Periode awal = periode gajian berjalan (konteks server).
  useEffect(() => {
    if (ctx && !kunci) setKunci(kunciPeriodeBawaan(ctx));
  }, [ctx, kunci]);

  useEffect(() => {
    if (!profile || !configured || !kunci) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    const [y, m] = kunci.split("-").map(Number);
    computeHonor(
      access?.teacherId || profile.teacher_id || profile.id,
      y,
      (m || 1) - 1,
      undefined,
      kunci
    )
      .then((v) => {
        if (!cancelled) setH(v);
      })
      .catch(() => {
        if (!cancelled) setError("Gagal memuat slip honor. Periksa koneksi internet Anda, lalu coba lagi.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [profile, configured, kunci, loadKey]);

  const periodeLabel = ctx ? periodeDariKonteks(ctx, kunci)?.label || "" : "";

  return (
    <div className="card">
      <h2>Slip honor saya</h2>
      <div>
        <label htmlFor="periode-gajian">Periode {labelModePeriode(ctx)}</label>
        {ctx ? (
          <PeriodePicker
            id="periode-gajian"
            ctx={ctx}
            value={kunci || kunciPeriodeBawaan(ctx)}
            onChange={setKunci}
          />
        ) : (
          <p className="muted">Memuat daftar periode…</p>
        )}
      </div>
      <PeriodeBelumMulaiNote ctx={ctx} />
      <PeriodeKonteksError state={ctxState} />
      {error && <LoadError message={error} onRetry={() => setLoadKey((k) => k + 1)} />}
      {loading && !h ? (
        <div style={{ marginTop: 14 }}>
          <SkeletonTable rows={5} />
        </div>
      ) : h ? (
        <table className="data slip" style={{ marginTop: 14 }}>
          <tbody>
            <tr>
              <td>
                Honor Mengajar
                <div className="muted" style={{ fontSize: 12.5 }}>{h.jpMengajar} JP × {rp(h.tarif)}</div>
              </td>
              <td className="mono" style={{ textAlign: "right" }}>{rp(h.honorMengajar)}</td>
            </tr>
            <tr>
              <td>
                Honor Guru Piket
                <div className="muted" style={{ fontSize: 12.5 }}>{h.jpPiket} JP × {rp(h.tarif)} — menggantikan guru lain</div>
              </td>
              <td className="mono" style={{ textAlign: "right" }}>{rp(h.honorPiket)}</td>
            </tr>
            <tr><td>Jumlah JP disetujui (di-ACC)</td><td className="mono" style={{ textAlign: "right" }}>{h.totalJp} JP</td></tr>
            <tr><td>Tunjangan jabatan</td><td className="mono" style={{ textAlign: "right" }}>{rp(h.tunjangan)}</td></tr>
            <tr>
              <td>
                {h.rincianBonus.length > 0 ? (
                  <button
                    type="button"
                    className="adj-link"
                    onClick={() => setSheet("bonus")}
                    aria-label={`Bonus ${rp(h.bonus)} — ketuk untuk melihat rincian`}
                  >
                    Bonus <span aria-hidden="true">›</span>
                    <span className="adj-link-hint">ketuk untuk rincian</span>
                  </button>
                ) : (
                  "Bonus"
                )}
              </td>
              <td className="mono" style={{ textAlign: "right" }}>{rp(h.bonus)}</td>
            </tr>
            <tr>
              <td>
                {h.rincianPotongan.length > 0 ? (
                  <button
                    type="button"
                    className="adj-link"
                    onClick={() => setSheet("potongan")}
                    aria-label={`Potongan ${rp(h.potongan)} — ketuk untuk melihat rincian`}
                  >
                    Potongan <span aria-hidden="true">›</span>
                    <span className="adj-link-hint">ketuk untuk rincian</span>
                  </button>
                ) : (
                  "Potongan"
                )}
              </td>
              <td className="mono" style={{ textAlign: "right" }}>− {rp(h.potongan)}</td>
            </tr>
            <tr className="slip-total"><td><b>Total diterima</b></td><td className="mono" style={{ textAlign: "right" }}>{rp(h.total)}</td></tr>
          </tbody>
        </table>
      ) : null}
      <p className="muted" style={{ fontSize: 13 }}>
        Hanya presensi berstatus Di-ACC admin yang masuk hitungan slip ini.
      </p>
      <div className="actions">
        <Link
          className="btn ghost"
          href={kunci ? `/guru/slip?mode=periode&periode=${encodeURIComponent(kunci)}` : "/guru/slip"}
        >
          Buka Slip Gaji (PDF)
        </Link>
      </div>
      {sheet && h && (
        <AdjRincianSheet
          judul={sheet === "bonus" ? "Rincian Bonus" : "Rincian Pengurangan Gaji"}
          subjudul={periodeLabel}
          entries={sheet === "bonus" ? h.rincianBonus : h.rincianPotongan}
          kurang={sheet === "potongan"}
          total={sheet === "bonus" ? h.bonus : h.potongan}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}

"use client";
import { useCallback, useState } from "react";
import { apiGet, apiSend } from "@/lib/api";
import { LoadError, SkeletonCards, useFirstLoad } from "@/components/Loading";
import Petunjuk from "@/components/Petunjuk";
import { useToast } from "@/components/Toast";
import { useProfile } from "@/lib/useProfile";
import { labelRentang } from "@/lib/periode";
import type { Holiday, HolidayStatus } from "@/lib/types";

type LiburRow = Holiday & { status: HolidayStatus };

const STATUS_CHIP: Record<HolidayStatus, { kelas: string; label: string }> = {
  berlangsung: { kelas: "pill live", label: "Sedang Berlangsung" },
  akan_datang: { kelas: "pill pending", label: "Akan Datang" },
  selesai: { kelas: "pill done", label: "Selesai" },
};

/**
 * LIBUR — kelola periode libur (fitur 2026-12-07).
 * Admin menetapkan rentang tanggal + keterangan. Selama tanggal WIB
 * hari ini berada dalam rentang mana pun, presensi BARU (mengajar &
 * piket) ditolak server dengan pesan berisi keterangan itu; guru
 * melihat pengumuman "Libur" di Beranda & form presensi.
 * Menyelesaikan sesi yang sudah berjalan tetap boleh. Rentang boleh
 * dijadwalkan jauh hari — aktif sendiri saat tanggalnya tiba.
 */
export default function LiburPage() {
  const { configured } = useProfile({ requireAdmin: true });
  const toast = useToast();
  const [rows, setRows] = useState<LiburRow[]>([]);
  const [mulai, setMulai] = useState("");
  const [selesai, setSelesai] = useState("");
  const [keterangan, setKeterangan] = useState("");
  const [saving, setSaving] = useState(false);
  const [delTarget, setDelTarget] = useState<LiburRow | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  const load = useCallback(async () => {
    const d = await apiGet<{ libur: LiburRow[] }>("/api/admin/libur");
    setRows(d.libur);
  }, []);
  const { loading, error, retry } = useFirstLoad(load, configured);

  const tanggalRancu = !!mulai && !!selesai && selesai < mulai;
  const formValid = !!mulai && !!selesai && !tanggalRancu && keterangan.trim().length > 0;

  async function simpan(e: React.FormEvent) {
    e.preventDefault();
    if (!formValid || saving) return;
    setSaving(true);
    try {
      const d = await apiSend<{ message?: string }>("/api/admin/libur", "POST", {
        tanggal_mulai: mulai,
        tanggal_selesai: selesai,
        keterangan: keterangan.trim(),
      });
      toast.success(d.message || "Periode libur disimpan.");
      setMulai("");
      setSelesai("");
      setKeterangan("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan libur.");
    } finally {
      setSaving(false);
    }
  }

  async function doDelete() {
    if (!delTarget || delBusy) return;
    setDelBusy(true);
    try {
      const d = await apiSend<{ message?: string }>("/api/admin/libur", "DELETE", {
        id: delTarget.id,
      });
      toast.success(d.message || "Periode libur dihapus.");
      setDelTarget(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus libur.");
    } finally {
      setDelBusy(false);
    }
  }

  return (
    <>
      <div className="guru-wrap">
        <Petunjuk
          steps={[
            <>
              Isi <b>Tanggal Mulai</b>, <b>Tanggal Selesai</b>, dan{" "}
              <b>Keterangan</b> (wajib) — misalnya &quot;Libur Hari Raya Idul
              Fitri&quot;. Keterangan tampil apa adanya di pengumuman guru.
            </>,
            <>
              Selama tanggal hari ini berada dalam rentang libur,{" "}
              <b>presensi baru (mengajar &amp; piket) ditolak</b> oleh sistem.
              Sesi yang sudah berjalan tetap boleh diselesaikan.
            </>,
            <>
              Libur boleh <b>dijadwalkan jauh hari</b>: statusnya &quot;Akan
              Datang&quot; dan aktif sendiri saat tanggal mulai tiba. Hapus
              periode untuk membatalkan atau mengakhiri libur lebih awal.
            </>,
          ]}
        />

        <section className="card" aria-label="Tambah periode libur" style={{ marginTop: "var(--sp-3)" }}>
          <h2>Tambah Periode Libur</h2>
          <form onSubmit={simpan}>
            <div className="grid2">
              <div>
                <label htmlFor="libur-mulai">Tanggal Mulai</label>
                <input
                  id="libur-mulai"
                  type="date"
                  value={mulai}
                  onChange={(e) => setMulai(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="libur-selesai">Tanggal Selesai</label>
                <input
                  id="libur-selesai"
                  type="date"
                  value={selesai}
                  min={mulai || undefined}
                  onChange={(e) => setSelesai(e.target.value)}
                  required
                />
              </div>
            </div>
            <label htmlFor="libur-keterangan">Keterangan</label>
            <input
              id="libur-keterangan"
              type="text"
              value={keterangan}
              maxLength={500}
              onChange={(e) => setKeterangan(e.target.value)}
              placeholder="mis. Libur Hari Raya Idul Fitri"
              required
            />
            {tanggalRancu && (
              <p className="mapel-dup-warn" role="alert">
                Tanggal selesai tidak boleh sebelum tanggal mulai.
              </p>
            )}
            <div className="actions" style={{ marginTop: 14 }}>
              <button type="submit" className="btn" disabled={!formValid || saving}>
                {saving ? "Menyimpan…" : "Simpan Periode Libur"}
              </button>
            </div>
          </form>
        </section>

        <section className="card" aria-label="Daftar periode libur" style={{ marginTop: "var(--sp-3)" }}>
          <h2>Daftar Periode Libur</h2>
          {loading && <SkeletonCards rows={2} />}
          {error && <LoadError message={error} onRetry={retry} />}
          {!loading && !error && rows.length === 0 && (
            <p className="muted" style={{ margin: 0 }}>
              Belum ada periode libur. Tambahkan lewat formulir di atas.
            </p>
          )}
          {!loading && !error && rows.length > 0 && (
            <div className="cat-list" style={{ marginTop: 0 }}>
              {rows.map((h) => {
                const chip = STATUS_CHIP[h.status];
                const rentang = labelRentang(h.tanggal_mulai, h.tanggal_selesai);
                return (
                  <div className="cat-item" key={h.id}>
                    <span className="cat-item-main">
                      <span
                        className="cat-item-name"
                        style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}
                      >
                        {rentang}
                        <span className={chip.kelas}>{chip.label}</span>
                      </span>
                      <span className="cat-used" style={{ textTransform: "none", letterSpacing: 0 }}>
                        {h.keterangan}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => setDelTarget(h)}
                      aria-label={`Hapus libur ${rentang}`}
                    >
                      Hapus
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* ---------- Modal hapus libur (pola proyek) ---------- */}
      {delTarget && (
        <div className="sheet-backdrop" onClick={() => !delBusy && setDelTarget(null)}>
          <div
            className="sheet-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Hapus periode libur"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>Hapus Periode Libur Ini?</h2>
            <p>
              Libur{" "}
              <b>{labelRentang(delTarget.tanggal_mulai, delTarget.tanggal_selesai)}</b>{" "}
              — {delTarget.keterangan} — akan dihapus.
              {delTarget.status === "berlangsung" &&
                " Libur ini SEDANG BERLANGSUNG: sesudah dihapus, guru bisa presensi lagi hari ini."}
            </p>
            <div className="actions" style={{ marginTop: 16 }}>
              <button
                type="button"
                className="btn ghost"
                disabled={delBusy}
                onClick={() => setDelTarget(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn danger"
                disabled={delBusy}
                onClick={doDelete}
              >
                {delBusy ? "Menghapus…" : "Hapus Libur"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

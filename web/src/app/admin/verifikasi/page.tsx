"use client";
import { useCallback, useEffect, useState } from "react";
import { apiGet, apiSend } from "@/lib/api";
import { LoadError, SkeletonCards, useFirstLoad } from "@/components/Loading";
import { NavIcon } from "@/components/Shell";
import { useToast } from "@/components/Toast";
import { useProfile } from "@/lib/useProfile";
import { jamWIB, tanggalPanjang, tanggalSingkat } from "@/lib/format";
import { photoFileName } from "@/lib/photoName";
import { jpEfektif } from "@/lib/selesai";
import { KeteranganGaji, SelesaiStatus } from "@/components/SelesaiSesi";
import { PiketBadge, PiketInfo } from "@/components/Piket";
import {
  AlasanTolak,
  InfoCard,
  InfoRow,
  SesiDetail,
  SesiHead,
  SesiRow,
} from "@/components/SesiList";
import type { Assignment, Attendance, Profile } from "@/lib/types";

interface Row extends Attendance {
  guru: string;
  mapel: string;
  photoUrl: string | null;
}

/** Chip alasan cepat pada modal Tolak — mengetuknya mengisi kolom teks. */
const ALASAN_CEPAT = [
  "Foto bukti tidak jelas",
  "Tanggal/jam tidak sesuai",
  "Bukan foto kegiatan mengajar",
  "Duplikat presensi",
];

/**
 * VERIFIKASI PRESENSI (admin) — antrean pengajuan sebagai DAFTAR
 * BARIS ala Data Guru: thumbnail foto kecil + nama + meta + chip +
 * tanggal menonjol; ketuk baris membuka DETAIL terstruktur (foto
 * besar → lightbox bersama, kepala rapi, kartu info label:nilai,
 * bar aksi ACC/Tolak sejajar) dalam halaman yang sama.
 * Menolak membuka MODAL aplikasi: admin bisa menulis alasan
 * penolakan (opsional, maks 500 karakter) yang disimpan ke
 * alasan_tolak dan tampil di riwayat guru & admin.
 */
export default function VerifikasiPage() {
  const { profile, configured } = useProfile({ requireAdmin: true });
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [tarif, setTarif] = useState(10000);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState("");
  const [tolakOpen, setTolakOpen] = useState(false);
  const [alasan, setAlasan] = useState("");

  const load = useCallback(async () => {
    // settings hanya untuk tarif pada Keterangan Gaji — kegagalannya
    // TIDAK boleh mengosongkan antrean verifikasi (temuan audit
    // 2026-12-07); jatuh ke tarif bawaan bila gagal.
    const [{ attendance }, { profiles }, { assignments }, settingsR] = await Promise.all([
      apiGet<{ attendance: Attendance[] }>("/api/attendance?status=menunggu"),
      apiGet<{ profiles: Profile[] }>("/api/profiles"),
      apiGet<{ assignments: Assignment[] }>("/api/assignments"),
      apiGet<{ settings: Record<string, string> }>("/api/settings").catch(
        () => null as { settings: Record<string, string> } | null
      ),
    ]);
    setTarif(Number(settingsR?.settings?.tarif_jp) || 10000);
    const pmap = new Map(profiles.map((p) => [p.id, p.full_name]));
    const amap = new Map(assignments.map((a) => [a.id, `${a.jenjang} — ${a.subject}`]));
    setRows(
      attendance.map((r) => ({
        ...r,
        guru: pmap.get(r.teacher_id) || "—",
        mapel: amap.get(r.assignment_id || "") || "—",
        // Foto hanya disajikan lewat route terautentikasi /api/foto/[id absensi];
        // null bila foto sudah dihapus otomatis (lewat 60 hari)
        photoUrl: r.photo_url ? `/api/foto/${r.id}` : null,
      }))
    );
  }, []);

  const { loading, error, retry } = useFirstLoad(load, configured);

  // Kunci gulir latar + Esc menutup modal Tolak, pola sama seperti
  // lembar Selesai Sesi (tidak menutup saat keputusan sedang diproses).
  const sibuk = busyId !== "";
  useEffect(() => {
    if (!tolakOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !sibuk) setTolakOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [tolakOpen, sibuk]);

  async function decide(
    r: Row,
    status: "acc" | "tolak",
    alasanTolak?: string
  ): Promise<boolean> {
    if (!profile) return false;
    setBusyId(r.id);
    let ok = false;
    try {
      await apiSend("/api/attendance", "PATCH", {
        id: r.id,
        status,
        ...(status === "tolak" ? { alasan_tolak: alasanTolak ?? "" } : {}),
      });
      ok = true;
      toast.success(
        status === "acc"
          ? `Presensi ${r.guru} berhasil di-ACC.`
          : `Presensi ${r.guru} berhasil ditolak.`
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal memproses presensi.");
    }
    setBusyId("");
    load().catch(() => null);
    return ok;
  }

  const selected = rows.find((r) => r.id === selectedId) || null;

  if (!loading && !error && selected) {
    const r = selected;
    return (
      <div className="card">
        <SesiDetail
          onBack={() => setSelectedId(null)}
          backLabel="Kembali ke antrean"
          photoUrl={r.photoUrl}
          fotoHilang={r.photoUrl ? null : "terhapus"}
          photoAlt={`Foto bukti ${r.guru}`}
          photoFileName={photoFileName(r.photo_url)}
        >
          <SesiHead
            title={r.guru}
            sub={r.mapel}
            chips={
              <>
                <span className="pill pending">Menunggu</span>
                <PiketBadge sesi={r} />
                <SelesaiStatus sesi={r} />
              </>
            }
          />
          <InfoCard>
            <InfoRow label="Mengajar">
              <span className="mono">{String(r.start_time).slice(0, 5)}–{String(r.end_time).slice(0, 5)}</span>
              {" WIB · "}
              <b>{jpEfektif(r)} JP</b>
            </InfoRow>
            <InfoRow label="Presensi">
              <span className="mono">{jamWIB(r.submitted_at)}</span> WIB
            </InfoRow>
            <InfoRow label="Tanggal">{tanggalPanjang(r.date)}</InfoRow>
            {r.room ? <InfoRow label="Ruang">{r.room}</InfoRow> : null}
            {r.material ? <InfoRow label="Materi">{r.material}</InfoRow> : null}
          </InfoCard>
          <PiketInfo sesi={r} />
          <KeteranganGaji sesi={r} tarif={tarif} />
          <AlasanTolak sesi={r} />
          <div className="verif-actions">
            <button
              className="btn ok"
              disabled={busyId === r.id}
              onClick={async () => {
                if (await decide(r, "acc")) setSelectedId(null);
              }}
            >
              ACC
            </button>
            <button
              className="btn danger-soft"
              disabled={busyId === r.id}
              onClick={() => {
                setAlasan("");
                setTolakOpen(true);
              }}
            >
              Tolak
            </button>
          </div>
        </SesiDetail>

        {tolakOpen && (
          <div
            className="sheet-backdrop"
            onClick={() => {
              if (!sibuk) setTolakOpen(false);
            }}
          >
            <div
              className="sheet-panel"
              role="dialog"
              aria-modal="true"
              aria-label="Tolak presensi"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sheet-ic danger">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
              </div>
              <h2>Tolak Presensi Ini?</h2>
              <p className="muted" style={{ margin: "0 0 4px" }}>
                {r.guru} · {tanggalSingkat(r.date)} · {r.mapel} ·{" "}
                <span className="mono">{String(r.start_time).slice(0, 5)}–{String(r.end_time).slice(0, 5)}</span> WIB
              </p>
              <p style={{ marginTop: 8 }}>
                Presensi yang ditolak <b>tidak masuk hitungan honor &amp; rekap</b>.
                Anda bisa menulis alasannya agar guru tahu apa yang perlu
                diperbaiki — alasan bersifat <b>opsional</b>.
              </p>
              <label>Alasan cepat</label>
              <div className="quick-chips">
                {ALASAN_CEPAT.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={alasan.trim() === c ? "quick-chip active" : "quick-chip"}
                    aria-pressed={alasan.trim() === c}
                    disabled={sibuk}
                    onClick={() => setAlasan(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <label htmlFor="alasan-tolak">Alasan penolakan (opsional)</label>
              <textarea
                id="alasan-tolak"
                rows={3}
                maxLength={500}
                value={alasan}
                onChange={(e) => setAlasan(e.target.value)}
                placeholder="cth. Foto bukti buram, jam di foto tidak terbaca"
                disabled={sibuk}
              />
              <div className="char-count">{alasan.length}/500</div>
              <div className="actions" style={{ marginTop: 16 }}>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setTolakOpen(false)}
                  disabled={sibuk}
                >
                  Batal
                </button>
                <button
                  type="button"
                  className="btn danger"
                  disabled={sibuk}
                  onClick={async () => {
                    if (await decide(r, "tolak", alasan)) {
                      setTolakOpen(false);
                      setSelectedId(null);
                    }
                  }}
                >
                  {sibuk ? "Memproses…" : "Tolak Presensi"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="card">
      <h2>Verifikasi presensi — antrean ({rows.length})</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Periksa foto bukti, waktu mengajar, dan jam presensinya. Hanya presensi yang
        di-ACC yang masuk hitungan honor &amp; rekap. Ketuk baris untuk melihat
        rincian dan memutuskan.
      </p>
      {loading && <SkeletonCards rows={3} />}
      {error && <LoadError message={error} onRetry={retry} />}
      {!loading && !error && rows.length > 0 && (
        <div className="sesi-rows">
          {rows.map((r) => (
            <SesiRow
              key={r.id}
              photoUrl={r.photoUrl}
              fotoHilang={r.photoUrl ? null : "terhapus"}
              photoFileName={photoFileName(r.photo_url)}
              photoAlt={`Foto bukti ${r.guru}`}
              title={r.guru}
              meta={`${r.mapel} · ${String(r.start_time).slice(0, 5)}–${String(r.end_time).slice(0, 5)} · ${jpEfektif(r)} JP`}
              chips={
                <>
                  <span className="pill pending">Menunggu</span>
                  <PiketBadge sesi={r} />
                  <SelesaiStatus sesi={r} />
                </>
              }
              dateLabel={tanggalSingkat(r.date)}
              onOpen={() => setSelectedId(r.id)}
            />
          ))}
        </div>
      )}
      {!loading && !error && rows.length === 0 && (
        <div className="empty-state">
          <span className="empty-ic"><NavIcon name="shieldCheck" size={28} /></span>
          <div className="empty-title">Antrean kosong</div>
          <p>Semua presensi sudah diputuskan.</p>
        </div>
      )}
    </div>
  );
}

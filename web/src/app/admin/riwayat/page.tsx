"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiGet } from "@/lib/api";
import { LoadError, SkeletonCards } from "@/components/Loading";
import { NavIcon } from "@/components/Shell";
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
import { useProfile } from "@/lib/useProfile";
import { NAMA_BULAN, jamWIB, periodeSekarangWIB, rp, tanggalSingkat } from "@/lib/format";
import { photoFileName } from "@/lib/photoName";
import type { Attendance } from "@/lib/types";

/**
 * RIWAYAT GURU (admin) — riwayat presensi SEUMUR per guru.
 * Langkah 1: cari & pilih guru (daftar menyaring langsung saat mengetik).
 * Langkah 2: ringkasan seumur + daftar sesi dengan PAGINATION
 * SERVER-SIDE (25 baris per halaman dari /api/admin/riwayat) — halaman
 * ini tidak pernah memuat ribuan baris sekaligus, jadi tetap ringan.
 * Foto bukti hanya dimuat untuk baris yang tampil (loading malas) dan
 * hanya ada ≤60 hari; lewat itu tampil keterangan jujur, datanya tetap.
 */

interface TeacherDir {
  id: string;
  full_name: string;
  is_active: boolean;
  mapel: string[];
  total_sesi: number;
}

interface RiwayatItem extends Attendance {
  jp_efektif: number;
  mapel: string | null;
  has_photo: boolean;
  foto_hilang: "terhapus" | "tidak-ada" | null;
}

interface RiwayatResp {
  teacher: { id: string; full_name: string; mapel: string[] };
  summary: {
    total_sesi: number;
    total_jp_acc: number;
    tarif_jp: number;
    estimasi_gaji_jp: number;
  };
  total: number;
  page: number;
  per: number;
  total_pages: number;
  items: RiwayatItem[];
}

const LABEL: Record<string, string> = { menunggu: "Menunggu", acc: "Di-ACC", tolak: "Ditolak" };
const PILL: Record<string, string> = { menunggu: "pending", acc: "approved", tolak: "rejected" };
const PER = 25;

/** "Senin, 5 Januari 2026" dari "2026-01-05" (dibaca sebagai tanggal kalender, bukan momen). */
function tanggalPanjang(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if ([y, m, d].some(Number.isNaN)) return ymd;
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export default function RiwayatGuruPage() {
  const { configured } = useProfile({ requireAdmin: true });

  /* ----- Langkah 1: direktori guru ----- */
  const [teachers, setTeachers] = useState<TeacherDir[]>([]);
  const [dirLoading, setDirLoading] = useState(true);
  const [dirError, setDirError] = useState("");
  const [dirNonce, setDirNonce] = useState(0);
  const [cari, setCari] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    (async () => {
      setDirLoading(true);
      setDirError("");
      try {
        const d = await apiGet<{ teachers: TeacherDir[] }>("/api/admin/riwayat");
        if (cancelled) return;
        setTeachers(d.teachers);
        // Praseleksi dari ?guru= (tautan langsung / tombol kembali browser).
        try {
          const q = new URLSearchParams(window.location.search).get("guru");
          if (q && d.teachers.some((t) => t.id === q)) setSelectedId(q);
        } catch {
          /* abaikan */
        }
      } catch (e) {
        if (!cancelled)
          setDirError(e instanceof Error ? e.message : "Gagal memuat daftar guru.");
      } finally {
        if (!cancelled) setDirLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [configured, dirNonce]);

  const pilihGuru = useCallback((id: string | null) => {
    setSelectedId(id);
    try {
      const url = id ? `/admin/riwayat?guru=${encodeURIComponent(id)}` : "/admin/riwayat";
      window.history.replaceState(null, "", url);
    } catch {
      /* abaikan */
    }
  }, []);

  const cocok = teachers.filter((t) => {
    const q = cari.trim().toLowerCase();
    if (!q) return true;
    return (
      t.full_name.toLowerCase().includes(q) ||
      t.mapel.some((m) => m.toLowerCase().includes(q))
    );
  });

  /* ----- Langkah 2: riwayat guru terpilih ----- */
  const nowRef = useRef(periodeSekarangWIB());
  const [bulan, setBulan] = useState(0); // 0 = semua bulan
  const [tahun, setTahun] = useState(nowRef.current.year);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<RiwayatResp | null>(null);
  const [detLoading, setDetLoading] = useState(false);
  const [detError, setDetError] = useState("");
  const [detNonce, setDetNonce] = useState(0);
  const [selected, setSelected] = useState<RiwayatItem | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const loadDetail = useCallback(async () => {
    if (!selectedId) return;
    setDetLoading(true);
    setDetError("");
    try {
      const params = new URLSearchParams({
        teacher_id: selectedId,
        page: String(page),
        per: String(PER),
      });
      if (bulan >= 1) {
        params.set("bulan", String(bulan));
        params.set("tahun", String(tahun));
      }
      const d = await apiGet<RiwayatResp>(`/api/admin/riwayat?${params.toString()}`);
      setData(d);
      // Halaman aktif melewati jangkauan (mis. data menyusut) → mundur
      // ke halaman terakhir yang ada; efek muat berjalan lagi.
      if (d.items.length === 0 && d.total > 0 && page > d.total_pages) {
        setPage(d.total_pages);
      }
    } catch (e) {
      setDetError(e instanceof Error ? e.message : "Gagal memuat riwayat guru.");
    } finally {
      setDetLoading(false);
    }
  }, [selectedId, page, bulan, tahun]);

  // Ganti guru / saringan → selalu kembali ke halaman 1. Efek ini
  // sengaja dideklarasikan SEBELUM efek muat agar reset terjadi dulu.
  useEffect(() => {
    setPage(1);
    setData(null);
    setSelected(null);
  }, [selectedId, bulan, tahun]);

  useEffect(() => {
    if (selectedId && configured) loadDetail().catch(() => null);
  }, [selectedId, configured, loadDetail, detNonce]);

  const totalPages = data?.total_pages ?? 1;
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PER;

  const goToPage = (p: number) => {
    setSelected(null);
    setPage(Math.min(Math.max(1, p), totalPages));
    listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Nomor halaman ringkas — pola yang sama dengan Data Guru.
  const pageNumbers: (number | "…")[] = (() => {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, k) => k + 1);
    const nums = [...new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1].filter((n) => n >= 1 && n <= totalPages))].sort((a, b) => a - b);
    const out: (number | "…")[] = [];
    nums.forEach((n, idx) => {
      if (idx > 0 && n - nums[idx - 1] > 1) out.push("…");
      out.push(n);
    });
    return out;
  })();

  /* ==================== TAMPILAN ==================== */
  if (!selectedId) {
    return (
      <div className="card">
        <h2>Riwayat Presensi Semua Guru — pilih guru</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Lihat seluruh riwayat presensi seorang guru sepanjang waktu, lengkap dengan
          bukti foto (foto tersimpan 60 hari; lewat itu datanya tetap ada dengan
          keterangan). Ketik nama guru atau mapel untuk menyaring, lalu ketuk gurunya.
        </p>
        <label htmlFor="cari-guru">Cari guru</label>
        <input
          id="cari-guru"
          type="search"
          placeholder="cth. Nur Windasari atau Matematika"
          value={cari}
          onChange={(e) => setCari(e.target.value)}
          autoComplete="off"
        />
        <div style={{ marginTop: "var(--sp-4)" }}>
          {dirLoading && <SkeletonCards rows={4} />}
          {dirError && (
            <LoadError
              message={dirError}
              onRetry={() => setDirNonce((n) => n + 1)}
            />
          )}
          {!dirLoading && !dirError && (
            <div className="guru-pick-list">
              {cocok.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="guru-pick"
                  onClick={() => pilihGuru(t.id)}
                >
                  <span className="gp-main">
                    <span className="gp-name">
                      {t.full_name}
                      {!t.is_active ? <span className="muted"> · nonaktif</span> : null}
                    </span>
                    <span className="gp-sub">
                      {t.mapel.length ? t.mapel.join(" · ") : "Belum ada mapel ajar"}
                    </span>
                  </span>
                  <span className="gp-count">
                    <b className="mono">{t.total_sesi}</b>
                    <span className="muted"> sesi</span>
                  </span>
                  <span className="gp-arrow" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
                  </span>
                </button>
              ))}
              {cocok.length === 0 && (
                <div className="empty-state">
                  <span className="empty-ic"><NavIcon name="users" size={28} /></span>
                  <div className="empty-title">Tidak ada guru yang cocok</div>
                  <p>Coba kata kunci lain — pencarian mencakup nama guru dan mapel yang diajar.</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  const guru = teachers.find((t) => t.id === selectedId);
  const nama = data?.teacher.full_name || guru?.full_name || "Guru";
  const mapelHeader = (data?.teacher.mapel.length ? data.teacher.mapel : guru?.mapel) || [];

  return (
    <>
      <div className="card">
        <div className="actions" style={{ marginTop: 0, marginBottom: "var(--sp-3)" }}>
          <button type="button" className="btn ghost small" onClick={() => pilihGuru(null)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
            Pilih guru lain
          </button>
        </div>
        <h2 style={{ marginBottom: 2 }}>{nama}</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          {mapelHeader.length ? mapelHeader.join(" · ") : "Belum ada mapel ajar"}
        </p>
        {data && (
          <>
            <div className="stat-grid" style={{ marginTop: "var(--sp-3)" }}>
              <div className="stat">
                <div className="v">{data.summary.total_sesi}</div>
                <div className="k">Total sesi presensi (seumur)</div>
              </div>
              <div className="stat">
                <div className="v">{data.summary.total_jp_acc} JP</div>
                <div className="k">Total JP dari sesi Di-ACC</div>
              </div>
              <div className="stat">
                <div className="v">{rp(data.summary.estimasi_gaji_jp)}</div>
                <div className="k">
                  Estimasi gaji dari JP Di-ACC (tarif {rp(data.summary.tarif_jp)}/JP, di luar
                  tunjangan, bonus &amp; potongan)
                </div>
              </div>
            </div>
            <div className="inline-form" style={{ marginTop: "var(--sp-4)" }}>
              <div>
                <label htmlFor="rw-bulan">Bulan</label>
                <select
                  id="rw-bulan"
                  value={bulan}
                  onChange={(e) => setBulan(Number(e.target.value))}
                >
                  <option value={0}>Semua bulan</option>
                  {NAMA_BULAN.map((b, i) => (
                    <option key={b} value={i + 1}>{b}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="rw-tahun">Tahun</label>
                <input
                  id="rw-tahun"
                  type="number"
                  value={tahun}
                  disabled={bulan === 0}
                  onChange={(e) => setTahun(Number(e.target.value) || nowRef.current.year)}
                />
              </div>
            </div>
            <p className="muted" style={{ marginBottom: 0 }}>
              {bulan === 0
                ? "Menampilkan semua sesi sepanjang waktu, terbaru lebih dulu."
                : `Menampilkan sesi ${NAMA_BULAN[bulan - 1]} ${tahun} saja. Ringkasan di atas tetap seumur.`}
            </p>
          </>
        )}
      </div>

      <div ref={listRef} />
      {detLoading && <SkeletonCards rows={4} />}
      {detError && <LoadError message={detError} onRetry={() => setDetNonce((n) => n + 1)} />}
      {!detLoading && !detError && data && data.items.length === 0 && (
        <div className="card">
          <div className="empty-state">
            <span className="empty-ic"><NavIcon name="history" size={28} /></span>
            <div className="empty-title">Belum ada presensi</div>
            <p>
              {bulan === 0
                ? "Guru ini belum pernah mengisi presensi."
                : `Tidak ada presensi pada ${NAMA_BULAN[bulan - 1]} ${tahun}. Coba bulan lain atau pilih "Semua bulan".`}
            </p>
          </div>
        </div>
      )}
      {!detLoading && !detError && data && selected && (
        <div className="card">
          <SesiDetail
            onBack={() => setSelected(null)}
            backLabel="Kembali ke daftar sesi"
            photoUrl={selected.has_photo ? `/api/foto/${selected.id}` : null}
            fotoHilang={selected.foto_hilang}
            photoAlt={`Foto bukti presensi ${nama}`}
            photoFileName={photoFileName(selected.photo_url)}
          >
            <SesiHead
              title={nama}
              sub={selected.mapel || "—"}
              chips={
                <>
                  <span className={`pill ${PILL[selected.status]}`}>{LABEL[selected.status]}</span>
                  <PiketBadge sesi={selected} />
                  <SelesaiStatus sesi={selected} />
                </>
              }
            />
            <InfoCard>
              <InfoRow label="Mengajar">
                <span className="mono">{String(selected.start_time).slice(0, 5)}–{String(selected.end_time).slice(0, 5)}</span>
                {" WIB · "}
                {selected.selesai_efektif === "dini" ? (
                  <>Diajukan {selected.jp} JP · Dijalankan <b>{selected.jp_efektif} JP</b></>
                ) : (
                  <b>{selected.jp_efektif} JP</b>
                )}
              </InfoRow>
              <InfoRow label="Presensi">
                <span className="mono">{jamWIB(selected.submitted_at)}</span> WIB
              </InfoRow>
              <InfoRow label="Tanggal">{tanggalPanjang(selected.date)}</InfoRow>
              {selected.room ? <InfoRow label="Ruang">{selected.room}</InfoRow> : null}
              {selected.material ? <InfoRow label="Materi">{selected.material}</InfoRow> : null}
            </InfoCard>
            <PiketInfo sesi={selected} />
            <KeteranganGaji sesi={selected} tarif={data.summary.tarif_jp} />
            <AlasanTolak sesi={selected} />
          </SesiDetail>
        </div>
      )}
      {!detLoading && !detError && data && !selected && data.items.length > 0 && (
        <div className="card">
          <div className="sesi-rows">
            {data.items.map((r) => (
              <SesiRow
                key={r.id}
                photoUrl={r.has_photo ? `/api/foto/${r.id}` : null}
                fotoHilang={r.foto_hilang}
                photoFileName={photoFileName(r.photo_url)}
                photoAlt={`Foto bukti presensi ${nama}`}
                title={r.mapel || "—"}
                meta={`Mengajar ${String(r.start_time).slice(0, 5)}–${String(r.end_time).slice(0, 5)} · ${r.jp_efektif} JP · Presensi ${jamWIB(r.submitted_at)} WIB`}
                chips={
                  <>
                    <span className={`pill ${PILL[r.status]}`}>{LABEL[r.status]}</span>
                    <PiketBadge sesi={r} />
                    <SelesaiStatus sesi={r} />
                  </>
                }
                dateLabel={tanggalSingkat(r.date)}
                onOpen={() => setSelected(r)}
              />
            ))}
          </div>
        </div>
      )}

      {!detLoading && !detError && data && !selected && data.total > 0 && (
        <nav className="pagination" aria-label="Halaman riwayat guru">
          <div className="page-info muted">
            Menampilkan {data.items.length ? pageStart + 1 : 0}–{pageStart + data.items.length} dari {data.total} sesi · Halaman {currentPage} dari {totalPages}
          </div>
          <div className="page-nav">
            <button
              type="button"
              className="btn ghost"
              disabled={currentPage <= 1}
              onClick={() => goToPage(currentPage - 1)}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
              Sebelumnya
            </button>
            <div className="page-numbers">
              {pageNumbers.map((n, k) =>
                n === "…" ? (
                  <span key={`e${k}`} className="page-ellipsis muted" aria-hidden="true">…</span>
                ) : (
                  <button
                    key={n}
                    type="button"
                    className={n === currentPage ? "page-num active" : "page-num"}
                    aria-current={n === currentPage ? "page" : undefined}
                    onClick={() => goToPage(n)}
                  >
                    {n}
                  </button>
                )
              )}
            </div>
            <button
              type="button"
              className="btn ghost"
              disabled={currentPage >= totalPages}
              onClick={() => goToPage(currentPage + 1)}
            >
              Berikutnya
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </button>
          </div>
        </nav>
      )}
    </>
  );
}

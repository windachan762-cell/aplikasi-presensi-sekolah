"use client";
import { useCallback, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { upload } from "@vercel/blob/client";
import { apiFetch, apiGet, apiSend } from "@/lib/api";
import { LoadError, SkeletonCards, useFirstLoad } from "@/components/Loading";
import Petunjuk from "@/components/Petunjuk";
import { useToast } from "@/components/Toast";
import { useProfile } from "@/lib/useProfile";
import { tanggalWaktuWIB } from "@/lib/format";
import type { JadwalPublik } from "@/lib/jadwal-server";

const PdfPreviewModal = dynamic(() => import("@/components/PdfPreviewModal"), {
  ssr: false,
});

/** Batas ukuran PDF jadwal — sama dengan yang ditegakkan server di token unggahan. */
const MAKS_PDF = 15 * 1024 * 1024;

function formatUkuran(bytes: number | null): string {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}

/**
 * JADWAL PELAJARAN — kelola PDF jadwal pelajaran (fitur 2026-12-07).
 * Admin mengunggah PDF (maks 15 MB) dengan judul; berkas naik
 * LANGSUNG dari browser ke Vercel Blob privat lewat token dari
 * /api/admin/jadwal/upload (tidak lewat body server), lalu
 * metadatanya didaftarkan ke server. Semua guru yang masuk melihat
 * daftarnya di menu Jadwal Pelajaran dan membukanya di popup PDF
 * yang sama dengan pratinjau slip. Hapus membuang berkas + barisnya.
 */
export default function JadwalAdminPage() {
  const { configured } = useProfile({ requireAdmin: true });
  const toast = useToast();
  const [rows, setRows] = useState<JadwalPublik[]>([]);
  const [judul, setJudul] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [preview, setPreview] = useState<JadwalPublik | null>(null);
  const [delTarget, setDelTarget] = useState<JadwalPublik | null>(null);
  const [delBusy, setDelBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const d = await apiGet<{ jadwal: JadwalPublik[] }>("/api/jadwal");
    setRows(d.jadwal);
  }, []);
  const { loading, error, retry } = useFirstLoad(load, configured);

  const uploading = progress !== null;
  const formValid = !!file && judul.trim().length > 0 && !uploading;

  function pilihFile(f: File | null) {
    if (!f) {
      setFile(null);
      return;
    }
    const isPdf = f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      toast.error("Berkas harus berformat PDF.");
      return;
    }
    if (f.size > MAKS_PDF) {
      toast.error("Ukuran PDF melebihi batas 15 MB.");
      return;
    }
    setFile(f);
    if (!judul.trim()) {
      setJudul(f.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim());
    }
  }

  async function unggah(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !judul.trim() || uploading) return;
    setProgress(0);
    try {
      const blob = await upload(`jadwal/${crypto.randomUUID()}.pdf`, file, {
        access: "private",
        handleUploadUrl: "/api/admin/jadwal/upload",
        contentType: "application/pdf",
        multipart: file.size > 4 * 1024 * 1024,
        onUploadProgress: (p) => setProgress(Math.round(p.percentage)),
      });
      const d = await apiSend<{ message?: string }>("/api/admin/jadwal", "POST", {
        judul: judul.trim(),
        blob_path: blob.pathname,
        nama_file: file.name,
        ukuran: file.size,
      });
      toast.success(d.message || "Jadwal pelajaran tersimpan.");
      setJudul("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengunggah jadwal.");
    } finally {
      setProgress(null);
    }
  }

  async function doDelete() {
    if (!delTarget || delBusy) return;
    setDelBusy(true);
    try {
      const res = await apiFetch(`/api/admin/jadwal/${delTarget.id}`, { method: "DELETE" });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(b.error || "Gagal menghapus jadwal.");
      }
      toast.success("Jadwal pelajaran dihapus.");
      setDelTarget(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus jadwal.");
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
              Isi <b>Judul</b> (misalnya &quot;Jadwal Pelajaran Semester Ganjil
              2026/2027&quot;), pilih berkas <b>PDF</b> (maksimal 15 MB), lalu
              tekan <b>Unggah Jadwal</b>.
            </>,
            <>
              Jadwal yang terunggah langsung bisa dilihat <b>semua guru</b>{" "}
              dari menu Jadwal Pelajaran di halaman guru mereka.
            </>,
            <>
              Tekan <b>Lihat</b> untuk memeriksa isi PDF, atau <b>Hapus</b>{" "}
              untuk membuang jadwal yang sudah tidak berlaku — berkasnya ikut
              terhapus dari penyimpanan.
            </>,
          ]}
        />

        <section className="card" aria-label="Unggah jadwal pelajaran" style={{ marginTop: "var(--sp-3)" }}>
          <h2>Unggah Jadwal Pelajaran</h2>
          <form onSubmit={unggah}>
            <label htmlFor="jadwal-judul">Judul Jadwal</label>
            <input
              id="jadwal-judul"
              type="text"
              value={judul}
              maxLength={200}
              onChange={(e) => setJudul(e.target.value)}
              placeholder="mis. Jadwal Pelajaran Semester Ganjil 2026/2027"
              required
            />
            <label htmlFor="jadwal-file">Berkas PDF</label>
            <input
              id="jadwal-file"
              ref={fileRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => pilihFile(e.target.files?.[0] || null)}
            />
            {file && (
              <p className="muted" style={{ margin: "6px 0 0" }}>
                {file.name} · {formatUkuran(file.size)}
              </p>
            )}
            {uploading && (
              <div style={{ marginTop: 12 }} role="status">
                <div
                  style={{
                    height: 8,
                    borderRadius: 999,
                    background: "var(--border, #dde3df)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: `${progress}%`,
                      background: "var(--primary)",
                      transition: "width .2s ease",
                    }}
                  />
                </div>
                <p className="muted" style={{ margin: "6px 0 0" }}>
                  Mengunggah… {progress}%
                </p>
              </div>
            )}
            <div className="actions" style={{ marginTop: 14 }}>
              <button type="submit" className="btn" disabled={!formValid}>
                {uploading ? "Mengunggah…" : "Unggah Jadwal"}
              </button>
            </div>
          </form>
        </section>

        <section className="card" aria-label="Daftar jadwal pelajaran" style={{ marginTop: "var(--sp-3)" }}>
          <h2>Daftar Jadwal Pelajaran</h2>
          {loading && <SkeletonCards rows={2} />}
          {error && <LoadError message={error} onRetry={retry} />}
          {!loading && !error && rows.length === 0 && (
            <p className="muted" style={{ margin: 0 }}>
              Belum ada jadwal pelajaran. Unggah PDF pertama lewat formulir di atas.
            </p>
          )}
          {!loading && !error && rows.length > 0 && (
            <div className="cat-list" style={{ marginTop: 0 }}>
              {rows.map((j) => (
                <div className="cat-item" key={j.id}>
                  <span className="cat-item-main">
                    <span className="cat-item-name">{j.judul}</span>
                    <span className="cat-used" style={{ textTransform: "none", letterSpacing: 0 }}>
                      {j.nama_file || "jadwal.pdf"} · {formatUkuran(j.ukuran)} · diunggah{" "}
                      {tanggalWaktuWIB(j.created_at)}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() => setPreview(j)}
                    aria-label={`Lihat jadwal ${j.judul}`}
                  >
                    Lihat
                  </button>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() => setDelTarget(j)}
                    aria-label={`Hapus jadwal ${j.judul}`}
                  >
                    Hapus
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {preview && (
        <PdfPreviewModal
          url={`/api/jadwal/${preview.id}/file`}
          title={preview.judul}
          onClose={() => setPreview(null)}
        />
      )}

      {/* ---------- Modal hapus jadwal (pola proyek) ---------- */}
      {delTarget && (
        <div className="sheet-backdrop" onClick={() => !delBusy && setDelTarget(null)}>
          <div
            className="sheet-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Hapus jadwal pelajaran"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>Hapus Jadwal Ini?</h2>
            <p>
              Jadwal <b>{delTarget.judul}</b> akan dihapus beserta berkas
              PDF-nya. Guru tidak bisa lagi melihat jadwal ini.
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
                {delBusy ? "Menghapus…" : "Hapus Jadwal"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

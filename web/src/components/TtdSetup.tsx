"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiGet, apiSend, apiFetch } from "@/lib/api";
import { useToast } from "@/components/Toast";
import Petunjuk from "@/components/Petunjuk";
import { tanggalDariWaktuWIB } from "@/lib/format";

/**
 * Kartu TTD DIGITAL di Pengaturan (dipakai bersama oleh Pengaturan
 * Admin & Pengaturan Guru — isinya selalu TTD akun yang sedang masuk).
 *
 * TTD adalah GAMBAR tanda tangan yang dibuat sekali oleh pemilik akun
 * dengan MENGGAMBAR langsung di papan gambar (canvas) — tidak ada
 * jalur unggah berkas. Gambar tersimpan tercetak otomatis pada
 * dokumen yang memuat tanda tangan pemiliknya (slip gaji, dst.).
 * Tepi kosong gambar dipangkas ke batas goresan di peramban sebelum
 * dikirim, dan server (lib/ttd-server.ts) yang menyimpannya.
 *
 * Papan gambar memakai DUA canvas bertumpuk: canvas panduan (garis
 * dasar putus-putus) di bawah, canvas goresan transparan di atas —
 * supaya garis panduan tidak ikut tersimpan & tidak mengotori
 * pemangkasan tepi gambar.
 */
export default function TtdSetup() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [hasTtd, setHasTtd] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hasInk, setHasInk] = useState(false);
  // Penanda pratinjau: berubah setiap simpan agar <img> memuat ulang.
  const [previewKey, setPreviewKey] = useState(0);

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const guideRef = useRef<HTMLCanvasElement | null>(null);
  const padRef = useRef<HTMLCanvasElement | null>(null);
  const strokeRef = useRef<{
    down: boolean;
    last: { x: number; y: number } | null;
    mid: { x: number; y: number } | null;
  }>({ down: false, last: null, mid: null });

  const muat = useCallback(async () => {
    try {
      const d = await apiGet<{ hasTtd: boolean; updatedAt: string | null }>(
        "/api/ttd"
      );
      setHasTtd(d.hasTtd);
      setUpdatedAt(d.updatedAt);
    } catch {
      /* kartu tetap tampil; keadaan dibaca sebagai belum punya TTD */
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    muat();
  }, [muat]);

  /* ---------- Papan gambar ---------- */
  const PAD_H = 180;

  const gambarPanduan = useCallback(() => {
    const cv = guideRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.width / dpr;
    const h = cv.height / dpr;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = "#B9CFC7";
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(14, h - 42);
    ctx.lineTo(w - 14, h - 42);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#B9CFC7";
    ctx.font = "600 13px sans-serif";
    ctx.fillText("×", 16, h - 48);
  }, []);

  // Ukur papan saat panel gambar dibuka: bitmap = CSS × devicePixelRatio
  // agar goresan tajam di layar retina.
  useEffect(() => {
    if (!drawing) return;
    const wrap = wrapRef.current;
    const guide = guideRef.current;
    const pad = padRef.current;
    if (!wrap || !guide || !pad) return;
    const dpr = window.devicePixelRatio || 1;
    const w = wrap.clientWidth;
    for (const cv of [guide, pad]) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(PAD_H * dpr);
      const ctx = cv.getContext("2d");
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    gambarPanduan();
    setHasInk(false);
    strokeRef.current = { down: false, last: null, mid: null };
  }, [drawing, gambarPanduan]);

  function posisi(e: React.PointerEvent): { x: number; y: number } {
    const cv = padRef.current!;
    const rect = cv.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function mulaiGores(e: React.PointerEvent) {
    e.preventDefault();
    const cv = padRef.current;
    if (!cv) return;
    cv.setPointerCapture(e.pointerId);
    const p = posisi(e);
    strokeRef.current = { down: true, last: p, mid: p };
    const ctx = cv.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#14201C";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
    setHasInk(true);
  }

  function lanjutGores(e: React.PointerEvent) {
    const st = strokeRef.current;
    if (!st.down || !st.last || !st.mid) return;
    e.preventDefault();
    const cv = padRef.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const p = posisi(e);
    const mid = { x: (st.last.x + p.x) / 2, y: (st.last.y + p.y) / 2 };
    ctx.strokeStyle = "#14201C";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(st.mid.x, st.mid.y);
    ctx.quadraticCurveTo(st.last.x, st.last.y, mid.x, mid.y);
    ctx.stroke();
    strokeRef.current = { down: true, last: p, mid };
  }

  function akhirGores() {
    strokeRef.current = { down: false, last: null, mid: null };
  }

  function ulangi() {
    const cv = padRef.current;
    const ctx = cv?.getContext("2d");
    if (cv && ctx) ctx.clearRect(0, 0, cv.width, cv.height);
    setHasInk(false);
    strokeRef.current = { down: false, last: null, mid: null };
  }

  /** Pangkas tepi transparan ke batas goresan (+bantalan tipis), lalu
   *  hasilkan data URL PNG dari potongan itu saja. */
  function hasilGambar(): string | null {
    const cv = padRef.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return null;
    const { width, height } = cv;
    const data = ctx.getImageData(0, 0, width, height).data;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 8) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    const pad = Math.round(10 * (window.devicePixelRatio || 1));
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(width - 1, maxX + pad);
    maxY = Math.min(height - 1, maxY + pad);
    const out = document.createElement("canvas");
    out.width = maxX - minX + 1;
    out.height = maxY - minY + 1;
    const octx = out.getContext("2d");
    if (!octx) return null;
    octx.drawImage(cv, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
    return out.toDataURL("image/png");
  }

  async function simpan() {
    const image = hasilGambar();
    if (!image) {
      toast.error("Gambar dulu tanda tangan Anda di papan gambar.");
      return;
    }
    setBusy(true);
    try {
      const d = await apiSend<{ ok: boolean; updatedAt: string | null }>(
        "/api/ttd",
        "POST",
        { image }
      );
      setHasTtd(true);
      setUpdatedAt(d.updatedAt);
      setPreviewKey((k) => k + 1);
      setDrawing(false);
      toast.success("TTD berhasil disimpan — mulai sekarang tercetak otomatis pada slip gaji Anda.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "TTD gagal disimpan. Coba lagi.");
    }
    setBusy(false);
  }

  async function hapus() {
    setBusy(true);
    try {
      const res = await apiFetch("/api/ttd", { method: "DELETE" });
      if (!res.ok) throw new Error("gagal");
      setHasTtd(false);
      setUpdatedAt(null);
      setConfirmDelete(false);
      toast.success("TTD berhasil dihapus. Kolom tanda tangan pada dokumen kembali kosong.");
    } catch {
      toast.error("TTD gagal dihapus. Coba lagi.");
    }
    setBusy(false);
  }

  return (
    <div>
      <p className="muted" style={{ marginTop: 0 }}>
        TTD Digital adalah <b>gambar tanda tangan Anda</b> yang dibuat sekali
        di sini dengan menggambar langsung di layar, lalu{" "}
        <b>tercetak otomatis</b> pada dokumen yang memuat tanda tangan Anda —
        misalnya slip gaji. Hanya Anda yang bisa membuat dan mengubah TTD
        akun Anda.
      </p>
      <Petunjuk
        steps={[
          <>
            Tekan <b>Buat TTD</b>, lalu <b>gambar tanda tangan Anda langsung</b>{" "}
            di papan gambar — pakai jari, stylus, atau mouse.
          </>,
          <>
            Kurang pas? Tekan <b>Ulangi</b> untuk menggambar dari awal. Sudah
            pas, tekan <b>Simpan TTD</b>.
          </>,
          <>
            Tepi kosong gambar <b>dipangkas otomatis</b> dan ukurannya
            menyesuaikan kolom tanda tangan di dokumen, jadi hasilnya selalu
            rapi di semua dokumen.
          </>,
          <>
            Untuk mengubahnya, tekan <b>Ganti TTD</b> dan gambar ulang; untuk
            mengosongkan kolom tanda tangan di dokumen, tekan <b>Hapus TTD</b>.
          </>,
        ]}
      />

      {loading ? (
        <p className="muted">Memeriksa TTD tersimpan…</p>
      ) : drawing ? (
        <div style={{ marginTop: 14 }}>
          <div className="ttd-pad" ref={wrapRef}>
            <canvas ref={guideRef} aria-hidden="true" />
            <canvas
              ref={padRef}
              className="ttd-draw"
              aria-label="Papan gambar tanda tangan"
              onPointerDown={mulaiGores}
              onPointerMove={lanjutGores}
              onPointerUp={akhirGores}
              onPointerCancel={akhirGores}
            />
            {!hasInk && (
              <div className="ttd-hint">Tanda tangan di sini</div>
            )}
          </div>
          <div
            style={{
              display: "flex",
              gap: 12,
              marginTop: 12,
              flexWrap: "wrap",
            }}
          >
            <button type="button" className="btn" disabled={!hasInk || busy} onClick={simpan}>
              {busy ? "Menyimpan…" : "Simpan TTD"}
            </button>
            <button type="button" className="btn ghost" disabled={!hasInk || busy} onClick={ulangi}>
              Ulangi
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={busy}
              onClick={() => setDrawing(false)}
            >
              Batal
            </button>
          </div>
        </div>
      ) : hasTtd ? (
        <div style={{ marginTop: 14 }}>
          <div className="ttd-preview">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={previewKey}
              src="/api/ttd/image"
              alt="Pratinjau TTD tersimpan"
            />
          </div>
          {updatedAt && (
            <p className="muted" style={{ fontSize: 13, marginTop: 8 }}>
              Disimpan {tanggalDariWaktuWIB(updatedAt)} — TTD ini yang tercetak
              pada dokumen Anda.
            </p>
          )}
          <div
            style={{
              display: "flex",
              gap: 12,
              marginTop: 10,
              flexWrap: "wrap",
            }}
          >
            <button type="button" className="btn" onClick={() => setDrawing(true)}>
              Ganti TTD
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => setConfirmDelete(true)}
            >
              Hapus TTD
            </button>
          </div>
        </div>
      ) : (
        <div style={{ marginTop: 14 }}>
          <p className="muted" style={{ marginTop: 0 }}>
            Anda <b>belum punya TTD</b> — kolom tanda tangan pada dokumen Anda
            masih kosong (untuk tanda tangan basah).
          </p>
          <button type="button" className="btn" onClick={() => setDrawing(true)}>
            Buat TTD
          </button>
        </div>
      )}

      {/* ---------- Modal hapus TTD ---------- */}
      {confirmDelete && (
        <div
          className="sheet-backdrop"
          onClick={() => !busy && setConfirmDelete(false)}
        >
          <div
            className="sheet-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Hapus TTD"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>Hapus TTD Ini?</h2>
            <p>
              Gambar tanda tangan Anda akan dihapus dari akun ini. Dokumen yang
              diterbitkan sesudahnya (misalnya slip gaji) kembali menampilkan
              kolom tanda tangan kosong. Anda bisa membuat TTD baru kapan saja.
            </p>
            <div className="actions" style={{ marginTop: 16 }}>
              <button
                type="button"
                className="btn ghost"
                disabled={busy}
                onClick={() => setConfirmDelete(false)}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn danger"
                disabled={busy}
                onClick={hapus}
              >
                {busy ? "Menghapus…" : "Hapus TTD"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

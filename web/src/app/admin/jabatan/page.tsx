"use client";
import { useCallback, useRef, useState } from "react";
import { apiGet, apiSend } from "@/lib/api";
import { LoadError, SkeletonCards, useFirstLoad } from "@/components/Loading";
import Petunjuk from "@/components/Petunjuk";
import { useToast } from "@/components/Toast";
import { useProfile } from "@/lib/useProfile";
import type { PositionRow } from "@/lib/types";

const XIcon = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
);

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * SETTING JABATAN — katalog jabatan (data induk).
 * Meniru struktur & gaya halaman Setting Mapel (/admin/mapel),
 * tetapi SATU daftar tunggal: jabatan tidak mengenal jenjang, jadi
 * tidak ada akordeon per jenjang. Admin menambah/menghapus jabatan
 * katalog di sini; jabatan katalog menjadi isi dropdown saat
 * mengisikan jabatan ke guru di Data Guru → Kelola Jabatan.
 *
 * Logika pintar form sama seperti Setting Mapel: duplikat terdeteksi
 * saat mengetik (peringatan sebaris + tombol nonaktif), Enter =
 * tambah, setelah berhasil kolom dikosongkan dan tetap fokus.
 * Jabatan yang masih dipakai guru TIDAK bisa dihapus (server menolak
 * 409; modalnya pun menjelaskan & menyembunyikan tombol hapus).
 */
export default function SettingJabatanPage() {
  const { configured } = useProfile({ requireAdmin: true });
  const toast = useToast();
  const [positions, setPositions] = useState<PositionRow[]>([]);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const focusInput = () =>
    requestAnimationFrame(() => inputRef.current?.focus());

  const load = useCallback(async () => {
    const { positions } = await apiGet<{ positions: PositionRow[] }>("/api/positions");
    setPositions(positions);
  }, []);
  const { loading, error, retry } = useFirstLoad(load, configured);

  // Duplikat terdeteksi SAAT MENGETIK terhadap katalog yang termuat
  // (nama dibersihkan, tidak peka huruf).
  const dup =
    !!norm(draft) && positions.some((p) => norm(p.name) === norm(draft));

  async function addPosition(e: React.FormEvent) {
    e.preventDefault();
    const name = draft.trim().replace(/\s+/g, " ");
    if (!name) {
      toast.error("Nama jabatan tidak boleh kosong.");
      return;
    }
    if (dup) {
      toast.error(`Jabatan ${name} sudah ada di katalog.`);
      return;
    }
    try {
      await apiSend("/api/positions", "POST", { name });
      toast.success(`Jabatan berhasil ditambahkan ke katalog: ${name}.`);
      // Kolom dikosongkan & tetap fokus — admin bisa langsung
      // menambah jabatan berikutnya berurutan.
      setDraft("");
      focusInput();
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Gagal menambah jabatan.");
    }
    load().catch(() => null);
  }

  // ---------- Hapus jabatan katalog: konfirmasi modal aplikasi ----------
  const [delTarget, setDelTarget] = useState<PositionRow | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  async function doDeletePosition() {
    if (!delTarget) return;
    setDelBusy(true);
    try {
      await apiSend("/api/positions", "DELETE", { id: delTarget.id });
      toast.success(`Jabatan berhasil dihapus dari katalog: ${delTarget.name}.`);
      setDelTarget(null);
    } catch (e2) {
      // Pesan server ditampilkan apa adanya (mis. penolakan 409).
      toast.error(e2 instanceof Error ? e2.message : "Gagal menghapus jabatan.");
    }
    setDelBusy(false);
    load().catch(() => null);
  }

  return (
    <>
      <div className="guru-wrap">
        <Petunjuk
          steps={[
            <>
              Tambah jabatan lewat kolom <b>Tambah Jabatan</b> di bawah —
              jabatan yang ditambahkan langsung bisa dipilih saat mengisi
              jabatan guru di <b>Data Guru → Kelola Jabatan</b>.
            </>,
            <>
              Jabatan yang <b>masih dipakai guru tidak bisa dihapus</b> —
              lepaskan dulu dari gurunya lewat Kelola Jabatan, baru hapus
              di sini.
            </>,
          ]}
        />

        {loading && <SkeletonCards rows={4} />}
        {error && <LoadError message={error} onRetry={retry} />}
        {!loading && !error && (
          <section className="card" aria-label="Katalog jabatan" style={{ marginTop: "var(--sp-3)" }}>
            <form className="mapel-add-form" onSubmit={addPosition}>
              <div className="mapel-add-line" style={{ marginTop: 0 }}>
                <input
                  ref={inputRef}
                  aria-label="Nama jabatan baru"
                  placeholder="cth. Kepala Sekolah"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn ghost"
                  disabled={!draft.trim() || dup}
                >
                  Tambah
                </button>
              </div>
              {dup && (
                <p className="mapel-dup-warn" role="alert">
                  Jabatan ini sudah ada di katalog
                </p>
              )}
            </form>
            {positions.length === 0 ? (
              <div className="cat-empty">Belum ada jabatan</div>
            ) : (
              <div className="cat-list">
                {positions.map((p) => (
                  <div className="cat-item" key={p.id}>
                    <span className="cat-item-main">
                      <span className="cat-item-name">{p.name}</span>
                      <span className="cat-used">
                        {p.usedBy > 0 ? `dipakai ${p.usedBy} guru` : "belum dipakai"}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="mapel-del mapel-del-big cat-del"
                      aria-label={`Hapus jabatan ${p.name} dari katalog`}
                      title="Hapus jabatan"
                      onClick={() => setDelTarget(p)}
                    >
                      <XIcon />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {/* ---------- Modal hapus jabatan katalog ---------- */}
      {delTarget && (
        <div className="sheet-backdrop" onClick={() => !delBusy && setDelTarget(null)}>
          <div className="sheet-panel" role="dialog" aria-modal="true" aria-label="Hapus jabatan katalog" onClick={(e) => e.stopPropagation()}>
            {delTarget.usedBy > 0 ? (
              <>
                <h2>Jabatan Masih Dipakai</h2>
                <p>
                  Jabatan <b>{delTarget.name}</b> masih dipakai{" "}
                  <b>{delTarget.usedBy} guru</b>, jadi belum bisa dihapus dari
                  katalog. Lepaskan dulu dari guru-guru itu lewat{" "}
                  <b>Data Guru → Kelola Jabatan</b>, baru hapus di sini.
                </p>
                <div className="actions" style={{ marginTop: 16 }}>
                  <button type="button" className="btn" onClick={() => setDelTarget(null)}>Tutup</button>
                </div>
              </>
            ) : (
              <>
                <h2>Hapus Jabatan Ini?</h2>
                <p>
                  Jabatan <b>{delTarget.name}</b> akan dihapus dari katalog.
                  Jabatan ini tidak sedang dipakai guru mana pun, jadi
                  penghapusan tidak mengubah data guru.
                </p>
                <div className="actions" style={{ marginTop: 16 }}>
                  <button type="button" className="btn ghost" disabled={delBusy} onClick={() => setDelTarget(null)}>Batal</button>
                  <button type="button" className="btn danger" disabled={delBusy} onClick={doDeletePosition}>
                    {delBusy ? "Menghapus…" : "Hapus Jabatan"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

"use client";
import { useCallback, useRef, useState } from "react";
import { apiGet, apiSend } from "@/lib/api";
import { LoadError, SkeletonCards, useFirstLoad } from "@/components/Loading";
import Petunjuk from "@/components/Petunjuk";
import { useToast } from "@/components/Toast";
import { useProfile } from "@/lib/useProfile";

/** Baris katalog mapel (data induk) dari /api/subjects. */
type SubjectRow = {
  id: string;
  jenjang: string;
  name: string;
  usedBy: number;
};

const XIcon = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
);

const ChevronIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
);

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

const JENJANG = ["SMP", "SMA"] as const;
type Jenjang = (typeof JENJANG)[number];

/**
 * SETTING MAPEL — katalog mapel (data induk) SMP & SMA.
 * Admin menambah/menghapus mapel katalog di sini; mapel katalog
 * menjadi isi dropdown saat mengisikan mapel ke guru di Data Guru →
 * Kelola Mapel.
 *
 * Pola halaman (permintaan user): SEARCH di atas menyaring nama
 * mapel lintas jenjang; di bawahnya AKORDEON dua seksi (SMP, SMA)
 * yang eksklusif — ketuk kepala seksi untuk membukanya. Form tambah
 * mapel ada DI DALAM seksi, jadi jenjangnya menempel pada seksi
 * (prinsip jenjang-dulu terpenuhi secara struktur: buka seksi
 * jenjangnya dulu, baru bisa mengetik). Logika pintar form tetap:
 * duplikat terdeteksi saat mengetik (peringatan sebaris + tombol
 * nonaktif), Enter = tambah, setelah berhasil kolom dikosongkan dan
 * tetap fokus. Mapel yang masih dipakai guru TIDAK bisa dihapus
 * (server menolak 409; modalnya pun menjelaskan & menyembunyikan
 * tombol hapus).
 */
export default function SettingMapelPage() {
  const { configured } = useProfile({ requireAdmin: true });
  const toast = useToast();
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [query, setQuery] = useState("");
  // Seksi akordeon yang terbuka (di luar mode pencarian). Awal: SMP.
  const [openJenjang, setOpenJenjang] = useState<Jenjang | null>("SMP");
  // Isi kolom tambah per seksi (tiap seksi punya kolomnya sendiri).
  const [drafts, setDrafts] = useState<Record<Jenjang, string>>({ SMP: "", SMA: "" });
  const inputRefs = useRef<Partial<Record<Jenjang, HTMLInputElement | null>>>({});
  const focusInput = (j: Jenjang) =>
    requestAnimationFrame(() => inputRefs.current[j]?.focus());

  const load = useCallback(async () => {
    const { subjects } = await apiGet<{ subjects: SubjectRow[] }>("/api/subjects");
    setSubjects(subjects);
  }, []);
  const { loading, error, retry } = useFirstLoad(load, configured);

  const q = norm(query);
  const searching = q.length > 0;
  const itemsOf = (j: Jenjang) => subjects.filter((s) => s.jenjang === j);
  const shownOf = (j: Jenjang) =>
    itemsOf(j).filter((s) => !searching || norm(s.name).includes(q));
  // Selama pencarian: seksi yang punya hasil otomatis terbuka, yang
  // kosong runtuh; keadaan akordeon sebelum mencari TIDAK diubah
  // (openJenjang utuh) sehingga menghapus kata kunci memulihkannya.
  const isOpen = (j: Jenjang) =>
    searching ? shownOf(j).length > 0 : openJenjang === j;
  const noResults = searching && JENJANG.every((j) => shownOf(j).length === 0);

  function toggleSection(j: Jenjang) {
    if (searching) return; // keadaan dipaksa hasil pencarian; jangan ubah simpanan
    setOpenJenjang((prev) => (prev === j ? null : j));
  }

  // Duplikat terdeteksi SAAT MENGETIK terhadap katalog jenjang seksi
  // itu (nama dibersihkan, tidak peka huruf).
  const dupOf = (j: Jenjang) =>
    !!norm(drafts[j]) &&
    subjects.some((s) => s.jenjang === j && norm(s.name) === norm(drafts[j]));

  async function addSubject(j: Jenjang, e: React.FormEvent) {
    e.preventDefault();
    const name = drafts[j].trim().replace(/\s+/g, " ");
    if (!name) {
      toast.error("Nama mapel tidak boleh kosong.");
      return;
    }
    if (dupOf(j)) {
      toast.error(`Mapel ${name} untuk jenjang ${j} sudah ada di katalog.`);
      return;
    }
    try {
      await apiSend("/api/subjects", "POST", { jenjang: j, name });
      toast.success(`Mapel berhasil ditambahkan ke katalog: ${j} — ${name}.`);
      // Kolom dikosongkan & tetap fokus — admin bisa langsung
      // menambah mapel berikutnya berurutan di seksi yang sama.
      setDrafts((prev) => ({ ...prev, [j]: "" }));
      focusInput(j);
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Gagal menambah mapel.");
    }
    load().catch(() => null);
  }

  // ---------- Hapus mapel katalog: konfirmasi modal aplikasi ----------
  const [delTarget, setDelTarget] = useState<SubjectRow | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  async function doDeleteSubject() {
    if (!delTarget) return;
    setDelBusy(true);
    try {
      await apiSend("/api/subjects", "DELETE", { id: delTarget.id });
      toast.success(`Mapel berhasil dihapus dari katalog: ${delTarget.jenjang} — ${delTarget.name}.`);
      setDelTarget(null);
    } catch (e2) {
      // Pesan server ditampilkan apa adanya (mis. penolakan 409).
      toast.error(e2 instanceof Error ? e2.message : "Gagal menghapus mapel.");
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
              Gunakan kolom <b>Cari mapel…</b> untuk menyaring nama mapel di
              kedua jenjang sekaligus.
            </>,
            <>
              Ketuk kepala jenjang <b>SMP</b> atau <b>SMA</b> untuk membuka
              seksinya, lalu tambah mapel <b>di dalam seksi itu</b> — jenjang
              mapel mengikuti seksi yang dibuka. Mapel yang ditambahkan
              langsung bisa dipilih saat mengisi mapel guru di{" "}
              <b>Data Guru → Kelola Mapel</b>.
            </>,
            <>
              Mapel yang <b>masih dipakai guru tidak bisa dihapus</b> — lepaskan
              dulu dari gurunya lewat Kelola Mapel, baru hapus di sini.
            </>,
          ]}
        />

        <div className="guru-search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></svg>
          <input
            type="search"
            aria-label="Cari mapel di katalog"
            placeholder="Cari mapel…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {loading && <SkeletonCards rows={4} />}
        {error && <LoadError message={error} onRetry={retry} />}
        {!loading && !error && (
          <>
            {JENJANG.map((j) => {
              const all = itemsOf(j);
              const shown = shownOf(j);
              const open = isOpen(j);
              const dup = dupOf(j);
              const emptySearchSection = searching && shown.length === 0;
              return (
                <section
                  key={j}
                  className={
                    "card cat-section" +
                    (open ? " open" : "") +
                    (emptySearchSection ? " dim" : "")
                  }
                  aria-label={`Katalog mapel jenjang ${j}`}
                >
                  <button
                    type="button"
                    className="cat-head"
                    aria-expanded={open}
                    onClick={() => toggleSection(j)}
                  >
                    <span className="cat-head-title">{j}</span>
                    <span className="cat-badge">
                      {searching ? `${shown.length} dari ${all.length}` : all.length}
                    </span>
                    <span className="cat-chev"><ChevronIcon /></span>
                  </button>
                  {emptySearchSection ? (
                    <p className="cat-no-result">Tidak ada hasil di jenjang ini.</p>
                  ) : (
                    <div className="cat-body">
                      <div className="cat-inner">
                        <div className="cat-content">
                          <form className="mapel-add-form" onSubmit={(e) => addSubject(j, e)}>
                            <div className="mapel-add-line">
                              <input
                                ref={(el) => { inputRefs.current[j] = el; }}
                                aria-label={`Nama mapel ${j} baru`}
                                placeholder="cth. Matematika"
                                value={drafts[j]}
                                onChange={(e) =>
                                  setDrafts((prev) => ({ ...prev, [j]: e.target.value }))
                                }
                              />
                              <button
                                type="submit"
                                className="btn ghost"
                                disabled={!drafts[j].trim() || dup}
                              >
                                Tambah
                              </button>
                            </div>
                            {dup && (
                              <p className="mapel-dup-warn" role="alert">
                                Mapel ini sudah ada di {j}
                              </p>
                            )}
                          </form>
                          {shown.length === 0 ? (
                            <div className="cat-empty">Belum ada mapel</div>
                          ) : (
                            <div className="cat-list">
                              {shown.map((s) => (
                                <div className="cat-item" key={s.id}>
                                  <span className="cat-item-main">
                                    <span className="cat-item-name">{s.name}</span>
                                    <span className="cat-used">
                                      {s.usedBy > 0 ? `dipakai ${s.usedBy} guru` : "belum dipakai"}
                                    </span>
                                  </span>
                                  <button
                                    type="button"
                                    className="mapel-del mapel-del-big cat-del"
                                    aria-label={`Hapus mapel ${s.jenjang} ${s.name} dari katalog`}
                                    title="Hapus mapel"
                                    onClick={() => setDelTarget(s)}
                                  >
                                    <XIcon />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </section>
              );
            })}
            {noResults && (
              <p className="cat-search-empty">
                Tidak ada mapel yang cocok dengan pencarian.
              </p>
            )}
          </>
        )}
      </div>

      {/* ---------- Modal hapus mapel katalog ---------- */}
      {delTarget && (
        <div className="sheet-backdrop" onClick={() => !delBusy && setDelTarget(null)}>
          <div className="sheet-panel" role="dialog" aria-modal="true" aria-label="Hapus mapel katalog" onClick={(e) => e.stopPropagation()}>
            {delTarget.usedBy > 0 ? (
              <>
                <h2>Mapel Masih Dipakai</h2>
                <p>
                  Mapel <b>{delTarget.jenjang} — {delTarget.name}</b> masih dipakai{" "}
                  <b>{delTarget.usedBy} guru</b>, jadi belum bisa dihapus dari
                  katalog. Lepaskan dulu dari guru-guru itu lewat{" "}
                  <b>Data Guru → Kelola Mapel</b>, baru hapus di sini.
                </p>
                <div className="actions" style={{ marginTop: 16 }}>
                  <button type="button" className="btn" onClick={() => setDelTarget(null)}>Tutup</button>
                </div>
              </>
            ) : (
              <>
                <h2>Hapus Mapel Ini?</h2>
                <p>
                  Mapel <b>{delTarget.jenjang} — {delTarget.name}</b> akan dihapus
                  dari katalog. Mapel ini tidak sedang dipakai guru mana pun,
                  jadi penghapusan tidak mengubah data guru.
                </p>
                <div className="actions" style={{ marginTop: 16 }}>
                  <button type="button" className="btn ghost" disabled={delBusy} onClick={() => setDelTarget(null)}>Batal</button>
                  <button type="button" className="btn danger" disabled={delBusy} onClick={doDeleteSubject}>
                    {delBusy ? "Menghapus…" : "Hapus Mapel"}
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

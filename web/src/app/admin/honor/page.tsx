"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiGet, apiSend } from "@/lib/api";
import { LoadError, SkeletonTable, useFirstLoad } from "@/components/Loading";
import { useToast } from "@/components/Toast";
import { useProfile } from "@/lib/useProfile";
import Petunjuk from "@/components/Petunjuk";
import { NAMA_BULAN, periodeSekarangWIB, periodKey, rp, tanggalPanjang } from "@/lib/format";
import PeriodePicker, {
  kunciPeriodeBawaan,
  labelModePeriode,
  PeriodeBelumMulaiNote,
  periodeDariKonteks,
  PeriodeKonteksError,
  usePeriodeKonteksState,
} from "@/components/PeriodePicker";
import { tambahHari } from "@/lib/periode";
import type { Adjustment, AdjustmentKind, Profile } from "@/lib/types";

/** Tanggal hari ini (yyyy-mm-dd) menurut zona WIB, untuk bawaan isian tanggal. */
function hariIniStr(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

const XIcon = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
);

const TrashIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><path d="M10 11v6M14 11v6" /></svg>
);

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** Nilai dropdown alasan untuk isian teks bebas. */
const LAINNYA = "__lainnya__";

/** Satu kartu penyesuaian yang BELUM tersimpan (state lokal saja). */
interface DraftCard {
  id: number;
  direction: "tambah" | "kurang";
  /** "" = belum dipilih; id katalog alasan; atau LAINNYA = teks bebas. */
  alasanSel: string;
  alasanFree: string;
  /** Digit mentah nominal (tanpa pemisah ribuan). */
  amountRaw: string;
  error: string | null;
}

/** Pesan kesalahan satu kartu, atau null bila kartu sah. */
function cardError(c: DraftCard): string | null {
  const masalah: string[] = [];
  if (!c.alasanSel) {
    masalah.push("Alasan wajib dipilih.");
  } else if (c.alasanSel === LAINNYA && !c.alasanFree.trim()) {
    masalah.push("Alasan bebas wajib ditulis.");
  }
  if (!(Number(c.amountRaw) > 0)) {
    masalah.push("Nominal wajib diisi lebih dari Rp0.");
  }
  return masalah.length ? masalah.join(" ") : null;
}

export default function HonorAdminPage() {
  const { configured } = useProfile({ requireAdmin: true });
  const toast = useToast();
  const now = periodeSekarangWIB();
  const ctxState = usePeriodeKonteksState();
  const ctx = ctxState.ctx;
  const modeDua = ctx?.mode === "dua_mingguan";
  const [tarif, setTarif] = useState(10000);
  const [menitJp, setMenitJp] = useState(45);
  const [toleransi, setToleransi] = useState(10);
  const [teachers, setTeachers] = useState<Profile[]>([]);
  const [kinds, setKinds] = useState<AdjustmentKind[]>([]);
  const [year, setYear] = useState(now.year);
  const [month, setMonth] = useState(now.monthIdx0);
  const [adjs, setAdjs] = useState<(Adjustment & { guru: string })[]>([]);
  const [adjLoadError, setAdjLoadError] = useState(false);
  const [teacherId, setTeacherId] = useState("");
  const [cards, setCards] = useState<DraftCard[]>([]);
  const [savingAdj, setSavingAdj] = useState(false);
  const nextCardId = useRef(1);

  // Periode gajian terpilih (mode 2 Minggu) + tanggal efektif
  // penyesuaian. Pada mode Bulanan periode tetap dari Bulan/Tahun.
  const [kunci, setKunci] = useState("");
  useEffect(() => {
    if (ctx && !kunci) setKunci(kunciPeriodeBawaan(ctx));
  }, [ctx, kunci]);
  const selPeriode = modeDua
    ? (ctx ? periodeDariKonteks(ctx, kunci) : null) || ctx?.aktif || ctx?.pertama || null
    : null;
  const [tanggal, setTanggal] = useState("");
  // Bawaan tanggal: hari ini bila jatuh di dalam periode terpilih,
  // selain itu tanggal mulai periode. Berpindah periode menjepit
  // tanggal ke dalam rentang periode baru.
  useEffect(() => {
    const dari = modeDua && selPeriode ? selPeriode.dari : periodKey(year, month);
    const sampai = modeDua && selPeriode ? selPeriode.sampai : periodKey(month === 11 ? year + 1 : year, (month + 1) % 12);
    setTanggal((prev) => {
      if (prev && prev >= dari && prev < sampai) return prev;
      const today = hariIniStr();
      return today >= dari && today < sampai ? today : dari;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modeDua, selPeriode?.kunci, year, month]);

  const rentangDari = modeDua && selPeriode ? selPeriode.dari : periodKey(year, month);
  const rentangSampai =
    modeDua && selPeriode
      ? selPeriode.sampai
      : periodKey(month === 11 ? year + 1 : year, (month + 1) % 12);

  // Penjaga urutan: respons muatan lama yang tiba belakangan tidak
  // boleh menimpa data periode yang lebih baru dipilih.
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    // Inti kritis (pengaturan tarif + daftar guru) tetap satu nasib —
    // tanpa keduanya halaman memang tidak bisa bekerja.
    const [{ settings }, { profiles }] = await Promise.all([
      apiGet<{ settings: Record<string, string> }>("/api/settings"),
      apiGet<{ profiles: Profile[] }>("/api/profiles"),
    ]);
    if (seq !== loadSeq.current) return;
    setTarif(Number(settings.tarif_jp) || 10000);
    const mpj = Number(settings.menit_per_jp);
    setMenitJp(Number.isInteger(mpj) && mpj >= 1 && mpj <= 240 ? mpj : 45);
    const tol = Number(settings.toleransi_selesai_menit);
    setToleransi(Number.isInteger(tol) && tol >= 0 && tol <= 240 ? tol : 10);
    setTeachers(profiles);
    // Sekunder (daftar penyesuaian periode + katalog alasan) dimuat
    // TERPISAH: gagalnya tidak boleh mengosongkan seluruh halaman
    // (temuan audit 2026-12-07). Daftar penyesuaian yang gagal dimuat
    // DIKOSONGKAN + ditandai error — data periode lama tidak boleh
    // tampil seolah-olah data periode baru.
    const [adjR, kindR] = await Promise.allSettled([
      apiGet<{ adjustments: Adjustment[] }>(`/api/adjustments?dari=${rentangDari}&sampai=${rentangSampai}`),
      apiGet<{ kinds: AdjustmentKind[] }>("/api/adjustment-kinds"),
    ]);
    if (seq !== loadSeq.current) return;
    if (kindR.status === "fulfilled") setKinds(kindR.value.kinds);
    if (adjR.status === "fulfilled") {
      const pmap = new Map(profiles.map((t) => [t.id, t.full_name]));
      setAdjs(adjR.value.adjustments.map((x) => ({ ...x, guru: pmap.get(x.teacher_id) || "—" })));
      setAdjLoadError(false);
    } else {
      setAdjs([]);
      setAdjLoadError(true);
    }
  }, [rentangDari, rentangSampai]);

  const firstLoad = useFirstLoad(load, configured);
  // Muat ulang diam-diam saat periode berganti (muat pertama ditangani useFirstLoad)
  const periodInit = useRef(true);
  useEffect(() => {
    if (periodInit.current) {
      periodInit.current = false;
      return;
    }
    if (configured)
      load().catch(() => {
        // Inti gagal saat ganti periode: daftar penyesuaian lama
        // dikosongkan agar tidak terbaca sebagai data periode baru.
        setAdjs([]);
        setAdjLoadError(true);
      });
  }, [rentangDari, rentangSampai, configured, load]);

  async function saveTarif() {
    if (!Number.isInteger(menitJp) || menitJp < 1 || menitJp > 240) {
      toast.error("Lama 1 JP harus bilangan bulat antara 1–240 menit.");
      return;
    }
    if (!Number.isInteger(toleransi) || toleransi < 0 || toleransi > 240) {
      toast.error("Toleransi selesai awal harus bilangan bulat antara 0–240 menit.");
      return;
    }
    try {
      await apiSend("/api/settings", "PUT", { key: "tarif_jp", value: String(tarif) });
      await apiSend("/api/settings", "PUT", { key: "menit_per_jp", value: String(menitJp) });
      await apiSend("/api/settings", "PUT", { key: "toleransi_selesai_menit", value: String(toleransi) });
      toast.success(`Pengaturan berhasil disimpan: gaji per JP ${rp(tarif)} · lama 1 JP ${menitJp} menit · toleransi selesai awal ${toleransi} menit.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menyimpan pengaturan.");
    }
  }

  // ---------- Kartu penyesuaian (belum tersimpan) ----------
  function patchCard(id: number, patch: Partial<DraftCard>) {
    setCards((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  function addCard() {
    const id = nextCardId.current++;
    setCards((cs) => [
      ...cs,
      { id, direction: "tambah", alasanSel: "", alasanFree: "", amountRaw: "", error: null },
    ]);
  }

  function removeCard(id: number) {
    setCards((cs) => cs.filter((c) => c.id !== id));
  }

  function setCardDirection(c: DraftCard, direction: "tambah" | "kurang") {
    // Ganti arah → pilihan alasan direset & teks bebas dibersihkan,
    // karena daftar alasan mengikuti arah kartu.
    patchCard(c.id, { direction, alasanSel: "", alasanFree: "", error: null });
  }

  const totalTambah = cards.reduce(
    (s, c) => s + (c.direction === "tambah" ? Number(c.amountRaw) || 0 : 0),
    0
  );
  const totalKurang = cards.reduce(
    (s, c) => s + (c.direction === "kurang" ? Number(c.amountRaw) || 0 : 0),
    0
  );
  const efekBersih = totalTambah - totalKurang;

  async function saveCards() {
    // Tanggal efektif WAJIB di dalam periode terpilih — handler klik
    // tidak menegakkan min/max HTML, dan server menurunkan periode
    // DARI tanggal: tanggal yang terpeleset keluar periode akan
    // tersimpan di periode lain dan tampak "hilang" dari daftar ini
    // (temuan audit 2026-12-07).
    if (!tanggal || tanggal < rentangDari || tanggal >= rentangSampai) {
      toast.error(
        `Tanggal penyesuaian harus berada di dalam periode terpilih (${tanggalPanjang(rentangDari)} – ${tanggalPanjang(tambahHari(rentangSampai, -1))}).`
      );
      return;
    }
    if (!teacherId) {
      toast.error("Guru wajib dipilih — satu guru berlaku untuk semua kartu penyesuaian.");
      return;
    }
    if (cards.length === 0) {
      toast.error("Belum ada kartu penyesuaian — ketuk Tambah Gaji terlebih dahulu.");
      return;
    }
    const errors = cards.map(cardError);
    if (errors.some(Boolean)) {
      setCards((cs) => cs.map((c, i) => ({ ...c, error: errors[i] })));
      const idx = errors.findIndex(Boolean);
      toast.error(`Kartu ke-${idx + 1}: ${errors[idx]}`);
      return;
    }
    const items = cards.map((c) => {
      if (c.alasanSel === LAINNYA) {
        return {
          direction: c.direction,
          kind_id: null,
          alasan: c.alasanFree.trim(),
          amount: Number(c.amountRaw),
        };
      }
      const kind = kinds.find((k) => k.id === c.alasanSel);
      return {
        direction: c.direction,
        kind_id: kind ? kind.id : null,
        alasan: kind ? kind.name : "",
        amount: Number(c.amountRaw),
      };
    });
    setSavingAdj(true);
    try {
      await apiSend("/api/adjustments", "POST", {
        teacher_id: teacherId,
        period: modeDua && selPeriode ? selPeriode.kunci : periodKey(year, month),
        tanggal,
        items,
      });
      toast.success("Penyesuaian berhasil disimpan untuk periode terpilih.");
      setCards([]);
      load().catch(() => null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menyimpan penyesuaian.");
    }
    setSavingAdj(false);
  }

  async function delAdj(id: string) {
    try {
      await apiSend("/api/adjustments", "DELETE", { id });
      toast.success("Penyesuaian berhasil dihapus.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menghapus penyesuaian.");
    }
    load().catch(() => null);
  }

  // ---------- Kelola Alasan (katalog) ----------
  const [kindDraft, setKindDraft] = useState("");
  const [kindDir, setKindDir] = useState<"tambah" | "kurang">("tambah");
  const kindInputRef = useRef<HTMLInputElement | null>(null);
  const kindDup =
    !!norm(kindDraft) && kinds.some((k) => norm(k.name) === norm(kindDraft));
  // Daftar kelola hanya memuat alasan KHUSUS (bukan bawaan); `kinds`
  // tetap memuat semua entri untuk dropdown alasan kartu.
  const kindsCustom = kinds.filter((k) => !k.is_builtin);

  async function addKind(e: React.FormEvent) {
    e.preventDefault();
    const name = kindDraft.trim().replace(/\s+/g, " ");
    if (!name) {
      toast.error("Nama alasan tidak boleh kosong.");
      return;
    }
    if (kindDup) {
      toast.error(`Alasan ${name} sudah ada di daftar alasan.`);
      return;
    }
    try {
      await apiSend("/api/adjustment-kinds", "POST", { name, direction: kindDir });
      toast.success(`Alasan berhasil ditambahkan: ${name} (${kindDir === "tambah" ? "penambah +" : "pengurang −"}).`);
      setKindDraft("");
      requestAnimationFrame(() => kindInputRef.current?.focus());
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Gagal menambah alasan.");
    }
    load().catch(() => null);
  }

  const [kindDelTarget, setKindDelTarget] = useState<AdjustmentKind | null>(null);
  const [kindDelBusy, setKindDelBusy] = useState(false);

  async function doDeleteKind() {
    if (!kindDelTarget) return;
    setKindDelBusy(true);
    try {
      await apiSend("/api/adjustment-kinds", "DELETE", { id: kindDelTarget.id });
      toast.success(`Alasan berhasil dihapus dari daftar: ${kindDelTarget.name}.`);
      setKindDelTarget(null);
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Gagal menghapus alasan.");
    }
    setKindDelBusy(false);
    load().catch(() => null);
  }

  return (
    <>
      <div className="card">
        <h2>Pengaturan tarif &amp; JP</h2>
        <div className="grid2">
          <div>
            <label htmlFor="tarif">Gaji per 1 JP (Rp) — bawaan dari file yayasan: Rp10.000</label>
            <input id="tarif" type="number" min={0} step={500} value={tarif} onChange={(e) => setTarif(Number(e.target.value))} />
          </div>
          <div>
            <label htmlFor="menitjp">Lama 1 JP (menit)</label>
            <input id="menitjp" type="number" min={1} max={240} step={1} value={menitJp} onChange={(e) => setMenitJp(Number(e.target.value))} />
          </div>
        </div>
        <div className="grid2">
          <div>
            <label htmlFor="toleransi">Toleransi selesai awal (menit)</label>
            <input id="toleransi" type="number" min={0} max={240} step={1} value={toleransi} onChange={(e) => setToleransi(Number(e.target.value))} />
          </div>
        </div>
        <div className="inline-form" style={{ marginTop: 12 }}>
          <button className="btn" onClick={saveTarif}>Simpan Pengaturan</button>
        </div>
        <p className="muted">
          Lama 1 JP tampil sebagai keterangan di form presensi (1 JP = sekian menit); jumlah JP ditentukan guru sendiri saat mengisi presensi. Presensi lama tidak berubah.
          Tunjangan jabatan per guru diatur di menu Data Guru &amp; Mapel.
        </p>
        <Petunjuk
          steps={[
            <>
              Bila guru menandai sesi <b>selesai sebelum jam rencana berakhir</b>, JP yang
              dibayar dihitung dari <b>durasi mengajar nyata</b> — bukan JP rencana.
            </>,
            <>
              JP terakhir yang belum penuh tetap dihitung <b>penuh</b> bila kekurangannya
              tidak lebih dari <b>toleransi</b> di samping (bawaan 10 menit); lewat dari itu,
              JP yang belum tuntas itu hangus — JP yang sudah tuntas selalu dibayar.
            </>,
            <>
              Toleransi yang dipakai tidak pernah mencapai lama 1 JP (dibatasi otomatis di
              bawahnya). Mengubah toleransi hanya berlaku untuk sesi yang diselesaikan
              sesudahnya — <b>hitungan sesi lama tidak berubah</b>.
            </>,
          ]}
        />
      </div>

      <div className="card">
        <h2>Penyesuaian honor per guru</h2>
        <Petunjuk
          steps={[
            <>
              Pilih <b>periode gajian, tanggal penyesuaian, dan guru</b> — satu guru
              berlaku untuk semua kartu penyesuaian di bawah. Periode mengikuti{" "}
              <b>Mode Gajian</b> di Pengaturan: per bulan, atau blok 2 minggu; tanggal
              menentukan periode tempat penyesuaian ini dihitung.
            </>,
            <>
              Ketuk <b>+ Tambah Gaji</b> untuk menambah kartu baru, lalu pilih{" "}
              <b>Bonus</b> atau <b>Pengurangan Gaji</b>, pilih <b>alasan</b> (atau pilih{" "}
              <b>Lainnya</b> untuk menulis alasan sendiri), lalu isi <b>nominal</b>.
            </>,
            <>
              Ketuk <b>Simpan Penyesuaian</b> — semua kartu tersimpan sekaligus. Alasan
              yang sering dipakai bisa didaftarkan di <b>Kelola Alasan</b> di bawah agar
              tinggal dipilih.
            </>,
            <>
              Slip gaji merinci tiap penyesuaian sebagai{" "}
              <b>{"Bonus — {alasan}"}</b> / <b>{"Pengurangan Gaji — {alasan}"}</b>.
            </>,
          ]}
        />
        {modeDua ? (
          <div className="grid2">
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
            <div>
              <label htmlFor="tanggal-adj">Tanggal penyesuaian</label>
              <input
                id="tanggal-adj"
                type="date"
                value={tanggal}
                min={rentangDari}
                max={tambahHari(rentangSampai, -1)}
                onChange={(e) => setTanggal(e.target.value)}
              />
            </div>
          </div>
        ) : (
          <>
            <div className="grid2">
              <div>
                <label htmlFor="bulan">Bulan</label>
                <select id="bulan" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
                  {NAMA_BULAN.map((b, i) => <option key={b} value={i}>{b}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="tahun">Tahun</label>
                <input id="tahun" type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} />
              </div>
            </div>
            <div>
              <label htmlFor="tanggal-adj">Tanggal penyesuaian (di dalam bulan ini)</label>
              <input
                id="tanggal-adj"
                type="date"
                value={tanggal}
                min={rentangDari}
                max={tambahHari(rentangSampai, -1)}
                onChange={(e) => setTanggal(e.target.value)}
              />
            </div>
          </>
        )}
        {modeDua && <PeriodeBelumMulaiNote ctx={ctx} />}
        <PeriodeKonteksError state={ctxState} />
        <div>
          <label htmlFor="guru">Guru</label>
          <select id="guru" value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
            <option value="">— pilih guru —</option>
            {teachers.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
          </select>
        </div>

        {cards.length === 0 ? (
          <p className="muted" style={{ marginTop: 16 }}>
            Belum ada penyesuaian — ketuk Tambah Gaji untuk menambah bonus atau pengurangan.
          </p>
        ) : (
          <div className="adj-cards">
            {cards.map((c, idx) => {
              const alasanOptions = kinds.filter(
                (k) => !k.is_builtin && k.direction === c.direction
              );
              return (
                <div key={c.id} className={`adj-card${c.error ? " invalid" : ""}`}>
                  <div className="adj-card-head">
                    <span className="adj-card-title">Kartu ke-{idx + 1}</span>
                    <button
                      type="button"
                      className="adj-card-del"
                      aria-label={`Hapus kartu ke-${idx + 1}`}
                      title="Hapus kartu"
                      onClick={() => removeCard(c.id)}
                    >
                      <TrashIcon />
                    </button>
                  </div>
                  <div className="seg-row" role="group" aria-label={`Arah penyesuaian kartu ke-${idx + 1}`} style={{ marginTop: 6 }}>
                    <button
                      type="button"
                      className={c.direction === "tambah" ? "seg-btn active" : "seg-btn"}
                      aria-pressed={c.direction === "tambah"}
                      onClick={() => setCardDirection(c, "tambah")}
                    >
                      Bonus (+)
                    </button>
                    <button
                      type="button"
                      className={c.direction === "kurang" ? "seg-btn active-neg" : "seg-btn"}
                      aria-pressed={c.direction === "kurang"}
                      onClick={() => setCardDirection(c, "kurang")}
                    >
                      Pengurangan Gaji (−)
                    </button>
                  </div>
                  <div>
                    <label htmlFor={`alasan-${c.id}`}>Alasan</label>
                    <select
                      id={`alasan-${c.id}`}
                      value={c.alasanSel}
                      onChange={(e) =>
                        patchCard(c.id, {
                          alasanSel: e.target.value,
                          alasanFree: e.target.value === LAINNYA ? c.alasanFree : "",
                          error: null,
                        })
                      }
                    >
                      <option value="">— pilih alasan —</option>
                      {alasanOptions.map((k) => (
                        <option key={k.id} value={k.id}>{k.name}</option>
                      ))}
                      <option value={LAINNYA}>Lainnya (tulis sendiri)</option>
                    </select>
                  </div>
                  {c.alasanSel === LAINNYA && (
                    <div>
                      <label htmlFor={`alasan-bebas-${c.id}`}>Alasan sendiri (wajib)</label>
                      <input
                        id={`alasan-bebas-${c.id}`}
                        value={c.alasanFree}
                        onChange={(e) => patchCard(c.id, { alasanFree: e.target.value, error: null })}
                        placeholder="cth. Memenangkan lomba guru berprestasi"
                      />
                    </div>
                  )}
                  <div>
                    <label htmlFor={`nominal-${c.id}`}>Nominal (Rp)</label>
                    <input
                      id={`nominal-${c.id}`}
                      type="text"
                      inputMode="numeric"
                      value={c.amountRaw ? Number(c.amountRaw).toLocaleString("id-ID") : ""}
                      onChange={(e) =>
                        patchCard(c.id, {
                          amountRaw: e.target.value.replace(/\D/g, ""),
                          error: null,
                        })
                      }
                      placeholder="cth. 500.000"
                    />
                  </div>
                  {c.error && (
                    <p className="adj-card-error" role="alert">{c.error}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="inline-form" style={{ marginTop: 14 }}>
          <button type="button" className="btn ghost" onClick={addCard}>+ Tambah Gaji</button>
        </div>

        {cards.length > 0 && (
          <>
            <p className="adj-subtotal">
              Total penambah + {rp(totalTambah)} · Total pengurang − {rp(totalKurang)} · Efek bersih{" "}
              {efekBersih < 0 ? "−" : "+"} {rp(Math.abs(efekBersih))}
            </p>
            <div className="inline-form" style={{ marginTop: 12 }}>
              <button type="button" className="btn" disabled={savingAdj} onClick={saveCards}>
                {savingAdj ? "Menyimpan…" : "Simpan Penyesuaian"}
              </button>
            </div>
          </>
        )}

        {firstLoad.loading && <SkeletonTable rows={4} />}
        {firstLoad.error && <LoadError message={firstLoad.error} onRetry={firstLoad.retry} />}
        {!firstLoad.loading && adjLoadError && (
          <LoadError
            message="Gagal memuat daftar penyesuaian periode ini. Daftar dikosongkan agar data periode lain tidak terbaca sebagai data periode ini."
            onRetry={() => load().catch(() => null)}
          />
        )}
        {!firstLoad.loading && !firstLoad.error && adjs.length > 0 && (
          <div className="adj-list">
            {adjs.map((a) => (
              <div key={a.id} className="adj-row">
                <div className="adj-main">
                  <div className="adj-top">
                    <span className="adj-name">{a.guru}</span>
                    <span className={`pill ${a.direction === "tambah" ? "approved" : "rejected"}`}>
                      {a.kind_name}
                    </span>
                  </div>
                  {a.note && a.note !== a.kind_name ? <div className="adj-note">{a.note}</div> : null}
                  {a.tanggal ? (
                    <div className="adj-note">{tanggalPanjang(a.tanggal)}</div>
                  ) : null}
                </div>
                <div className="adj-side">
                  <span className={`adj-amt ${a.direction === "tambah" ? "in" : "out"}`}>
                    {a.direction === "tambah" ? "+" : "−"} {rp(a.amount)}
                  </span>
                  <button className="btn ghost small" onClick={() => delAdj(a.id)}>hapus</button>
                </div>
              </div>
            ))}
          </div>
        )}
        {!firstLoad.loading && !firstLoad.error && adjs.length === 0 && (
          <p className="muted" style={{ marginTop: 16 }}>Belum ada penyesuaian pada periode ini.</p>
        )}
      </div>

      <div className="card">
        <h2>Kelola Alasan</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Alasan yang bisa dipilih pada kartu penyesuaian di atas. Setiap alasan punya arah:
          <b> penambah (+)</b> menambah gaji, <b>pengurang (−)</b> mengurangi gaji. Alasan khusus
          tetap dihitung ke total yang sama di slip, rekap, dan Excel — slip gaji
          merincinya per entri beserta alasannya.
        </p>
        <form className="mapel-add-form" onSubmit={addKind}>
          <label htmlFor="jenis-baru">Nama alasan baru</label>
          <div className="mapel-add-line" style={{ marginTop: 6 }}>
            <input
              id="jenis-baru"
              ref={kindInputRef}
              placeholder="cth. THR / potongan kas"
              value={kindDraft}
              onChange={(e) => setKindDraft(e.target.value)}
            />
          </div>
          {kindDup && (
            <p className="mapel-dup-warn" role="alert">
              Alasan ini sudah ada di daftar alasan
            </p>
          )}
          <label style={{ marginTop: 12, display: "block" }}>Arah alasan</label>
          <div className="seg-row" role="group" aria-label="Arah alasan" style={{ marginTop: 6, maxWidth: 420 }}>
            <button
              type="button"
              className={kindDir === "tambah" ? "seg-btn active" : "seg-btn"}
              aria-pressed={kindDir === "tambah"}
              onClick={() => setKindDir("tambah")}
            >
              + Penambah
            </button>
            <button
              type="button"
              className={kindDir === "kurang" ? "seg-btn active-neg" : "seg-btn"}
              aria-pressed={kindDir === "kurang"}
              onClick={() => setKindDir("kurang")}
            >
              − Pengurang
            </button>
          </div>
          <div className="inline-form" style={{ marginTop: 12 }}>
            <button type="submit" className="btn" disabled={!kindDraft.trim() || kindDup}>
              Tambah Alasan
            </button>
          </div>
        </form>
        {kinds.length === 0 ? (
          <div className="cat-empty">Memuat daftar alasan…</div>
        ) : kindsCustom.length === 0 ? (
          <div className="cat-empty">Belum ada alasan khusus — tambahkan lewat form di atas.</div>
        ) : (
          <div className="cat-list">
            {kindsCustom.map((k) => (
              <div className="cat-item" key={k.id}>
                <span className="cat-item-main">
                  <span className="cat-item-name">
                    {k.name}{" "}
                    <span className={`pill ${k.direction === "tambah" ? "approved" : "rejected"}`}>
                      {k.direction === "tambah" ? "+ Penambah" : "− Pengurang"}
                    </span>
                  </span>
                  <span className="cat-used">
                    {k.usedBy > 0
                      ? `dipakai ${k.usedBy} penyesuaian`
                      : "belum dipakai"}
                  </span>
                </span>
                <button
                  type="button"
                  className="mapel-del mapel-del-big cat-del"
                  aria-label={`Hapus alasan ${k.name} dari daftar`}
                  title="Hapus alasan"
                  onClick={() => setKindDelTarget(k)}
                >
                  <XIcon />
                </button>
              </div>
            ))}
          </div>
        )}
        <Petunjuk
          steps={[
            <>
              Tambah alasan lewat kolom di atas — alasan baru langsung bisa dipilih pada
              kartu <b>Penyesuaian honor per guru</b>.
            </>,
            <>
              Alasan bawaan <b>tidak ada di daftar ini</b>; yang tampil hanya alasan
              khusus yang Anda daftarkan di sini.
            </>,
            <>
              Alasan yang <b>sudah dipakai penyesuaian tidak bisa dihapus</b>; entri lama
              tetap tampil dengan nama alasan saat dibuat, walau daftar alasan berubah.
            </>,
          ]}
        />
      </div>

      {/* ---------- Modal hapus alasan ---------- */}
      {kindDelTarget && (
        <div className="sheet-backdrop" onClick={() => !kindDelBusy && setKindDelTarget(null)}>
          <div className="sheet-panel" role="dialog" aria-modal="true" aria-label="Hapus alasan" onClick={(e) => e.stopPropagation()}>
            {kindDelTarget.usedBy > 0 ? (
              <>
                <h2>Alasan Masih Dipakai</h2>
                <p>
                  Alasan <b>{kindDelTarget.name}</b> sudah dipakai{" "}
                  <b>{kindDelTarget.usedBy} penyesuaian</b>, jadi belum bisa dihapus
                  dari daftar. Hapus dulu penyesuaian-penyesuaian itu, baru hapus
                  alasannya di sini.
                </p>
                <div className="actions" style={{ marginTop: 16 }}>
                  <button type="button" className="btn" onClick={() => setKindDelTarget(null)}>Tutup</button>
                </div>
              </>
            ) : (
              <>
                <h2>Hapus Alasan Ini?</h2>
                <p>
                  Alasan <b>{kindDelTarget.name}</b> akan dihapus dari daftar. Alasan ini
                  belum dipakai penyesuaian mana pun, jadi penghapusan tidak mengubah
                  data gaji.
                </p>
                <div className="actions" style={{ marginTop: 16 }}>
                  <button type="button" className="btn ghost" disabled={kindDelBusy} onClick={() => setKindDelTarget(null)}>Batal</button>
                  <button type="button" className="btn danger" disabled={kindDelBusy} onClick={doDeleteKind}>
                    {kindDelBusy ? "Menghapus…" : "Hapus Alasan"}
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

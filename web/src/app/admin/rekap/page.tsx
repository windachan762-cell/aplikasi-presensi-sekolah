"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch, apiGet } from "@/lib/api";
import { LoadError, SkeletonTable, useFirstLoad } from "@/components/Loading";
import StatTiles from "@/components/StatTiles";
import { useToast } from "@/components/Toast";
import { useProfile } from "@/lib/useProfile";
import { NAMA_BULAN, periodeSekarangWIB, rp } from "@/lib/format";
import { parseRedDatesText } from "@/lib/rekap-cal";
import PeriodePicker, {
  kunciPeriodeBawaan,
  labelModePeriode,
  PeriodeBelumMulaiNote,
  periodeDariKonteks,
  PeriodeStatusChip,
  PeriodeKonteksError,
  usePeriodeKonteksState,
} from "@/components/PeriodePicker";
import AdjRincianSheet from "@/components/AdjRincianSheet";
import { labelPenyesuaianClient } from "@/lib/adjLabel";
import type { AppSettings, Adjustment } from "@/lib/types";

interface TRow { jenjang: string; subject: string; perDay: number[]; totalJp: number }
interface TGroup {
  teacher: { id: string; full_name: string; position_allowance: number };
  rows: TRow[];
  adj: { bonus: number; potongan: number };
  diniCount?: number;
  total: number;
}
interface RekapResp {
  settings: AppSettings;
  groups: TGroup[];
  calendar: { days_in_month: number; red_dates: number[]; is_custom: boolean };
  tampilan: "periode" | "bulanan";
  modeGajian: string;
  periode: { mode: string; dari: string; sampai: string; label: string; kunci: string };
  kolom: { tanggal: string; nomor: number; merah: boolean }[];
}

/**
 * Kunci localStorage pilihan bulan/tahun terakhir di halaman Rekap.
 * Tanpa ini, refresh penuh selalu membuka bulan berjalan lagi
 * (state React mulai dari `new Date()`) sehingga pengaturan bulan
 * lain yang SUDAH tersimpan terlihat "hilang / kembali ke awal" —
 * bug yang dilaporkan user 6 Des 2026. Pola sama seperti
 * "presensi-mode" di Shell: baca dalam effect setelah mount,
 * simpan setiap perubahan.
 */
const PERIOD_KEY = "presensi-rekap-period";

export default function RekapPage() {
  const { configured } = useProfile({ requireAdmin: true });
  const toast = useToast();
  const now = periodeSekarangWIB();
  const ctxState = usePeriodeKonteksState();
  const ctx = ctxState.ctx;
  const [year, setYear] = useState(now.year);
  const [month, setMonth] = useState(now.monthIdx0);
  // Pemilih tampilan (tambahan Mode Gajian): "periode" mengikuti mode
  // gajian aktif (bawaan); "bulanan" = rekap bulan kalender yang
  // selalu tersedia di kedua mode.
  const [tampilan, setTampilan] = useState<"periode" | "bulanan">("periode");
  const [kunci, setKunci] = useState("");
  const [periodeInfo, setPeriodeInfo] = useState<RekapResp["periode"] | null>(null);
  const [kolomServer, setKolomServer] = useState<RekapResp["kolom"]>([]);
  // Lembar rincian bonus/potongan (Bagian 1) untuk guru terpilih.
  const [sheetAdj, setSheetAdj] = useState<{
    guru: string;
    kurang: boolean;
    entries: { label: string; amount: number }[];
    total: number;
  } | null>(null);
  useEffect(() => {
    if (ctx && !kunci) setKunci(kunciPeriodeBawaan(ctx));
  }, [ctx, kunci]);
  // Kunci pulihan localStorage bisa BASI terhadap mode/jangkar aktif
  // (admin mengganti mode gajian atau tanggal periode pertama di
  // Pengaturan): kunci yang tidak sah untuk konteks sekarang diganti
  // periode bawaan, bukan dipakai mentah sampai /api/rekap menjawab
  // 400 setiap halaman dibuka (temuan audit 2026-12-07).
  useEffect(() => {
    if (!ctx || !kunci) return;
    if (!periodeDariKonteks(ctx, kunci)) setKunci(kunciPeriodeBawaan(ctx));
  }, [ctx, kunci]);
  // false sampai pilihan tersimpan selesai dibaca dari localStorage;
  // pemuatan pertama digerbang ini agar tidak memuat bulan berjalan
  // dulu lalu berkedip ke bulan yang dipulihkan.
  const [periodRestored, setPeriodRestored] = useState(false);

  // Pulihkan pilihan bulan/tahun + tampilan terakhir (sekali, setelah mount).
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PERIOD_KEY);
      if (raw) {
        const p = JSON.parse(raw) as {
          year?: unknown;
          month?: unknown;
          tampilan?: unknown;
          kunci?: unknown;
        };
        const y = Number(p.year);
        const m = Number(p.month);
        if (Number.isInteger(y) && y >= 2000 && y <= 2100) setYear(y);
        if (Number.isInteger(m) && m >= 0 && m <= 11) setMonth(m);
        if (p.tampilan === "bulanan" || p.tampilan === "periode") setTampilan(p.tampilan);
        if (typeof p.kunci === "string" && p.kunci) setKunci(p.kunci);
      }
    } catch {
      /* localStorage tidak tersedia / simpanan rusak — pakai bulan berjalan */
    }
    setPeriodRestored(true);
  }, []);

  // Simpan pilihan setiap kali berubah (setelah pemulihan selesai,
  // agar nilai bawaan tidak menimpa simpanan sebelum sempat dibaca).
  useEffect(() => {
    if (!periodRestored) return;
    try {
      window.localStorage.setItem(PERIOD_KEY, JSON.stringify({ year, month, tampilan, kunci }));
    } catch {
      /* abaikan */
    }
  }, [year, month, tampilan, kunci, periodRestored]);
  const [tarif, setTarif] = useState(10000);
  const [groups, setGroups] = useState<TGroup[]>([]);
  // Pengaturan kalender rekap bulan terpilih (dari server; bawaan =
  // hari kalender sebenarnya + Minggu merah bila belum diatur admin).
  const [cal, setCal] = useState<{ days: number; red: number[]; isCustom: boolean }>({
    days: 31,
    red: [],
    isCustom: false,
  });
  const [daysInput, setDaysInput] = useState("");
  const [redText, setRedText] = useState("");
  const [calBusy, setCalBusy] = useState(false);
  const [calErr, setCalErr] = useState("");
  const ndays = cal.days;
  const redSet = new Set(cal.red);

  // Penjaga urutan: respons periode lama yang tiba belakangan tidak
  // menimpa data periode yang baru dipilih.
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const url =
      tampilan === "bulanan"
        ? `/api/rekap?tampilan=bulanan&year=${year}&month=${month + 1}`
        : `/api/rekap?tampilan=periode&periode=${encodeURIComponent(kunci || (ctx ? kunciPeriodeBawaan(ctx) : ""))}`;
    const data = await apiGet<RekapResp>(url);
    if (seq !== loadSeq.current) return;
    setTarif(data.settings.tarif_jp);
    setGroups(data.groups);
    setPeriodeInfo(data.periode);
    setKolomServer(data.kolom || []);
    setCal({
      days: data.calendar.days_in_month,
      red: data.calendar.red_dates,
      isCustom: data.calendar.is_custom,
    });
    setDaysInput(String(data.calendar.days_in_month));
    setRedText(data.calendar.red_dates.join(", "));
    setCalErr("");
  }, [year, month, tampilan, kunci, ctx]);

  // Pratinjau isian tanggal merah: token bukan nomor & nomor di luar
  // rentang jumlah hari ditandai, tidak ikut tersimpan.
  const parsedRed = parseRedDatesText(redText);
  const daysNum = Number(daysInput);
  const outOfRange = parsedRed.values.filter(
    (n) => !Number.isInteger(daysNum) || n < 1 || n > daysNum
  );
  const redPreviewErr = parsedRed.invalid.length
    ? `Bukan nomor tanggal: ${parsedRed.invalid.join(", ")}`
    : outOfRange.length
      ? `Tanggal di luar 1–${Number.isInteger(daysNum) ? daysNum : "?"}: ${outOfRange.join(", ")}`
      : "";

  async function saveCal() {
    setCalErr("");
    if (!Number.isInteger(daysNum) || daysNum < 1 || daysNum > 31) {
      setCalErr("Jumlah hari harus bilangan bulat antara 1 dan 31.");
      return;
    }
    if (parsedRed.invalid.length) {
      setCalErr(`Tanggal merah mengandung isian bukan nomor: ${parsedRed.invalid.join(", ")}.`);
      return;
    }
    if (outOfRange.length) {
      setCalErr(
        `Tanggal ${outOfRange.join(", ")} melebihi jumlah hari ${daysNum}. Hapus tanggal itu atau tambah jumlah hari dulu.`
      );
      return;
    }
    setCalBusy(true);
    // Simpan SELALU untuk bulan/tahun yang sedang tampil di pemilih
    // saat tombol diklik (state year/month saat ini).
    const res = await apiFetch("/api/rekap/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        year,
        month: month + 1,
        days_in_month: daysNum,
        red_dates: parsedRed.values,
      }),
    }).catch(() => null);
    if (!res || !res.ok) {
      setCalBusy(false);
      const b = res ? await res.json().catch(() => ({})) : {};
      toast.error((b as { error?: string }).error || "Gagal menyimpan pengaturan. Coba lagi.");
      return;
    }
    // SIMPAN YANG JUJUR: baca ulang dari server dan cocokkan dengan
    // yang baru disimpan. Toast "berhasil" HANYA bila bacaan-ulang
    // sama persis — tidak ada keberhasilan semu.
    const check = await apiGet<{
      days_in_month: number;
      red_dates: number[];
      is_custom: boolean;
    }>(`/api/rekap/settings?year=${year}&month=${month + 1}`).catch(() => null);
    setCalBusy(false);
    const samaPersis =
      check &&
      check.days_in_month === daysNum &&
      Array.isArray(check.red_dates) &&
      check.red_dates.length === parsedRed.values.length &&
      check.red_dates.every((n, i) => n === parsedRed.values[i]);
    if (!samaPersis) {
      toast.error(
        "Pengaturan belum terverifikasi tersimpan di server untuk bulan ini. Periksa koneksi lalu klik Simpan lagi."
      );
      return;
    }
    await load().catch(() => null);
    toast.success("Pengaturan kalender berhasil disimpan & terverifikasi — tabel di bawah dan unduhan .xlsx sudah memakainya.");
  }

  async function resetCal() {
    setCalErr("");
    setCalBusy(true);
    const res = await apiFetch(`/api/rekap/settings?year=${year}&month=${month + 1}`, {
      method: "DELETE",
    }).catch(() => null);
    if (!res || !res.ok) {
      setCalBusy(false);
      const b = res ? await res.json().catch(() => ({})) : {};
      toast.error((b as { error?: string }).error || "Gagal mengembalikan ke bawaan kalender. Coba lagi.");
      return;
    }
    // Baca ulang: pastikan pengaturan khusus benar-benar sudah hilang.
    const check = await apiGet<{ is_custom: boolean }>(
      `/api/rekap/settings?year=${year}&month=${month + 1}`
    ).catch(() => null);
    setCalBusy(false);
    if (!check || check.is_custom) {
      toast.error(
        "Pengembalian ke bawaan belum terverifikasi di server. Periksa koneksi lalu coba lagi."
      );
      return;
    }
    await load().catch(() => null);
    toast.success("Pengaturan bulan ini dikembalikan ke bawaan kalender: jumlah hari sebenarnya, hari Minggu diblok merah.");
  }

  // Muat pertama menunggu pemulihan periode selesai, supaya halaman
  // langsung membuka bulan terakhir yang dipilih (bukan bulan
  // berjalan yang lalu berkedip pindah).
  const firstLoad = useFirstLoad(load, configured && periodRestored && (tampilan === "bulanan" || Boolean(ctx)));
  // Muat ulang diam-diam saat pilihan berganti (muat pertama via useFirstLoad)
  const periodInit = useRef(true);
  useEffect(() => {
    if (periodInit.current) {
      periodInit.current = false;
      return;
    }
    if (configured && periodRestored) load().catch(() => null);
  }, [year, month, tampilan, kunci, configured, periodRestored, load]);

  const grand = groups.reduce((s, g) => s + g.total, 0);
  const totalJp = groups.reduce((s, g) => s + g.rows.reduce((x, r) => x + r.totalJp, 0), 0);

  // Kolom grid efektif: tampilan Bulanan memakai pengaturan kalender
  // (perilaku lama persis); tampilan Periode memakai kolom tanggal
  // dari server (14 tanggal blok pada mode 2 Minggu).
  const kolomEfektif: { nomor: number; merah: boolean }[] =
    tampilan === "periode" && kolomServer.length > 0
      ? kolomServer.map((k) => ({ nomor: k.nomor, merah: k.merah }))
      : Array.from({ length: ndays }, (_, i) => ({
          nomor: i + 1,
          merah: redSet.has(i + 1),
        }));
  const nkolom = kolomEfektif.length;

  // Unduh rekap mengikuti tampilan yang sedang terbuka; URL disusun
  // SAAT tombol diklik + penanda waktu unik (`t`) agar unduhan selalu
  // segar dari server.
  function downloadRekap(e: React.MouseEvent) {
    e.preventDefault();
    const base =
      tampilan === "bulanan"
        ? `/api/export?tampilan=bulanan&year=${year}&month=${month + 1}`
        : `/api/export?tampilan=periode&periode=${encodeURIComponent(kunci || (ctx ? kunciPeriodeBawaan(ctx) : ""))}`;
    window.location.href = `${base}&t=${Date.now()}`;
  }

  // Buka lembar rincian bonus/potongan satu guru untuk rentang
  // periode yang sedang tampil (Bagian 1).
  async function bukaRincian(g: TGroup, kurang: boolean) {
    if (!periodeInfo) return;
    try {
      const { adjustments } = await apiGet<{ adjustments: Adjustment[] }>(
        `/api/adjustments?dari=${periodeInfo.dari}&sampai=${periodeInfo.sampai}&teacher_id=${g.teacher.id}`
      );
      const entries = adjustments
        .filter((a) => (kurang ? a.direction === "kurang" : a.direction === "tambah"))
        .map((a) => ({ label: labelPenyesuaianClient(a), amount: a.amount }));
      setSheetAdj({
        guru: g.teacher.full_name,
        kurang,
        entries,
        total: kurang ? g.adj.potongan : g.adj.bonus,
      });
    } catch {
      toast.error("Gagal memuat rincian penyesuaian. Coba lagi.");
    }
  }

  return (
    <>
    <LogoCard />
    <div className="card">
      <h2>Rekap — format daftar hadir yayasan</h2>
      <div>
        <label>Tampilan rekap</label>
        <div className="seg-row" role="group" aria-label="Tampilan rekap" style={{ maxWidth: 460 }}>
          <button
            type="button"
            className={tampilan === "periode" ? "seg-btn active" : "seg-btn"}
            aria-pressed={tampilan === "periode"}
            onClick={() => setTampilan("periode")}
          >
            {labelModePeriode(ctx)}
          </button>
          <button
            type="button"
            className={tampilan === "bulanan" ? "seg-btn active" : "seg-btn"}
            aria-pressed={tampilan === "bulanan"}
            onClick={() => setTampilan("bulanan")}
          >
            Bulanan
          </button>
        </div>
        <p className="muted" style={{ marginTop: 6 }}>
          {tampilan === "periode"
            ? ctx?.mode === "dua_mingguan"
              ? "Mengikuti Mode Gajian Per 2 Minggu: grid berisi 14 hari blok gajian terpilih."
              : "Mengikuti Mode Gajian Per Bulan: sama dengan rekap bulanan bulan itu."
            : "Rekap bulan kalender — selalu tersedia di kedua mode gajian."}
        </p>
      </div>
      {tampilan === "periode" ? (
        <div className="grid2">
          <div>
            <label htmlFor="rekap-periode">Periode {labelModePeriode(ctx)}</label>
            {ctx ? (
              <PeriodePicker
                id="rekap-periode"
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
        </div>
      ) : (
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
      )}
      <div className="actions">
        <a className="btn gold" href="/api/export" onClick={downloadRekap}>Download file rekap</a>
        <span className="muted">
          {periodeInfo ? (
            <>
              Periode: {periodeInfo.label}{" "}
              <PeriodeStatusChip periode={periodeInfo} /> ·{" "}
            </>
          ) : (
            ""
          )}
          Tarif aktif {rp(tarif)}/JP · hanya presensi Di-ACC yang dihitung.
        </span>
      </div>
      {tampilan === "bulanan" && (
      <div className="cal-settings">
        <h3>Pengaturan Kalender Rekap</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          Untuk bulan {NAMA_BULAN[month]} {year}.{" "}
          {cal.isCustom
            ? "Bulan ini memakai pengaturan khusus yang tersimpan."
            : "Bulan ini masih memakai bawaan kalender: jumlah hari sebenarnya dan hari Minggu diblok merah."}{" "}
          Pengaturan ini berlaku untuk tabel di bawah dan unduhan .xlsx bulan ini.
        </p>
        <div className="grid2">
          <div>
            <label htmlFor="cal-days">Jumlah hari dalam bulan ini</label>
            <input
              id="cal-days"
              type="number"
              min={1}
              max={31}
              value={daysInput}
              onChange={(e) => setDaysInput(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="cal-red">Tanggal diblok merah</label>
            <input
              id="cal-red"
              type="text"
              inputMode="numeric"
              placeholder="Contoh: 1, 7, 14, 21, 25"
              value={redText}
              onChange={(e) => setRedText(e.target.value)}
            />
          </div>
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>
          Isi nomor tanggal bebas, sebanyak apa pun, pisahkan dengan koma atau spasi
          (mis. hari libur di luar hari Minggu). Kosongkan bila tidak ada tanggal merah.
        </p>
        {parsedRed.values.length > 0 && (
          <div className="chip-row" aria-label="Pratinjau tanggal merah">
            {parsedRed.values.map((n) => (
              <span key={n} className={outOfRange.includes(n) ? "chip red-chip bad" : "chip red-chip"}>
                {n}
              </span>
            ))}
          </div>
        )}
        {redPreviewErr && <div className="error">{redPreviewErr}</div>}
        {calErr && <div className="error">{calErr}</div>}
        <div className="actions">
          <button className="btn" onClick={saveCal} disabled={calBusy}>
            {calBusy ? "Menyimpan…" : "Simpan Pengaturan Bulan Ini"}
          </button>
          <button className="btn ghost" onClick={resetCal} disabled={calBusy}>
            Kembalikan ke bawaan kalender
          </button>
        </div>
      </div>
      )}
      {firstLoad.loading && <SkeletonTable rows={6} />}
      {firstLoad.error && <LoadError message={firstLoad.error} onRetry={firstLoad.retry} />}
      {!firstLoad.loading && !firstLoad.error && groups.length > 0 && (
        <StatTiles
          items={[
            { icon: "users", value: groups.length, label: "Guru di Rekap" },
            { icon: "layers", value: totalJp, label: tampilan === "bulanan" ? "Total JP Bulan Ini" : "Total JP Periode Ini" },
            { icon: "wallet", value: rp(grand), label: tampilan === "bulanan" ? "Total Honor Bulan Ini" : "Total Honor Periode Ini", highlight: true },
          ]}
        />
      )}
      <p className="rekap-hint">Geser tabel ke samping untuk melihat tanggal lain — kolom nama guru tetap menempel di kiri.</p>
      <div className="rekap-scroll">
        <table className="rekap">
          <thead>
            <tr>
              <th rowSpan={2} className="rekap-no">No.</th><th rowSpan={2} className="rekap-name">NAMA GURU</th><th rowSpan={2}>KELAS</th><th rowSpan={2}>BID. STUDY</th>
              <th colSpan={nkolom}>Tanggal</th><th rowSpan={2}>Jumlah JP</th><th rowSpan={2}>Tunjangan Jabatan</th><th rowSpan={2}>Jumlah Honor</th><th rowSpan={2}>Total</th>
            </tr>
            <tr>
              {kolomEfektif.map((k, i) => (
                <th key={i} className={k.merah ? "sun" : ""}>{k.nomor}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g, gi) =>
              g.rows.map((r, ri) => (
                <tr key={g.teacher.id + ri}>
                  {ri === 0 && <td rowSpan={g.rows.length} className="rekap-no">{gi + 1}</td>}
                  {ri === 0 && (
                    <td rowSpan={g.rows.length} className="rekap-name">
                      <b>{g.teacher.full_name}</b>
                      {g.diniCount ? (
                        <span className="rekap-dini-note">{g.diniCount} sesi JP tidak selesai</span>
                      ) : null}
                      <Link
                        className="rekap-slip-link"
                        href={
                          tampilan === "periode"
                            ? `/admin/slip?guru=${g.teacher.id}&mode=periode&periode=${encodeURIComponent(kunci || (ctx ? kunciPeriodeBawaan(ctx) : ""))}`
                            : `/admin/slip?guru=${g.teacher.id}&mode=bulanan&bulan=${month + 1}&tahun=${year}`
                        }
                      >
                        Slip Gaji
                      </Link>
                    </td>
                  )}
                  <td>{r.jenjang}</td>
                  <td style={{ textAlign: "left" }}>{r.subject}</td>
                  {r.perDay.slice(0, nkolom).map((v, d) => (
                    <td key={d} className={kolomEfektif[d]?.merah ? "sun" : ""}>{v ? v : ""}</td>
                  ))}
                  <td>{r.totalJp}</td>
                  {ri === 0 && <td rowSpan={g.rows.length}>{g.teacher.position_allowance ? rp(g.teacher.position_allowance) : "—"}</td>}
                  <td>{rp(r.totalJp * tarif)}</td>
                  {ri === 0 && (
                    <td rowSpan={g.rows.length}>
                      <b>{rp(g.total)}</b>
                      {(g.adj.bonus || g.adj.potongan) ? (
                        <div style={{ fontSize: 11 }}>
                          {g.adj.bonus ? (
                            <button
                              type="button"
                              className="adj-mini-btn"
                              onClick={() => bukaRincian(g, false)}
                              aria-label={`Bonus ${rp(g.adj.bonus)} untuk ${g.teacher.full_name} — ketuk untuk rincian`}
                            >
                              +bonus {rp(g.adj.bonus)}
                            </button>
                          ) : null}{" "}
                          {g.adj.potongan ? (
                            <button
                              type="button"
                              className="adj-mini-btn"
                              onClick={() => bukaRincian(g, true)}
                              aria-label={`Potongan ${rp(g.adj.potongan)} untuk ${g.teacher.full_name} — ketuk untuk rincian`}
                            >
                              −potongan {rp(g.adj.potongan)}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                  )}
                </tr>
              ))
            )}
            <tr>
              <td colSpan={nkolom + 7} style={{ textAlign: "center" }}><b>JUMLAH TOTAL</b></td>
              <td><b>{rp(grand)}</b></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    {sheetAdj && (
      <AdjRincianSheet
        judul={sheetAdj.kurang ? "Rincian Pengurangan Gaji" : "Rincian Bonus"}
        subjudul={`${sheetAdj.guru} · ${periodeInfo?.label || ""}`}
        entries={sheetAdj.entries}
        kurang={sheetAdj.kurang}
        total={sheetAdj.total}
        onClose={() => setSheetAdj(null)}
      />
    )}
    </>
  );
}

/**
 * Kartu Logo Sekolah — admin mengganti logo aplikasi dari sini.
 * Logo aktif disajikan publik lewat /api/logo (dipakai halaman depan,
 * login, dan sidebar); unggahan disimpan server (Vercel Blob) dan
 * path-nya dicatat di settings.logo_path, jadi langsung berlaku di
 * semua halaman tanpa redeploy.
 */
function LogoCard() {
  const toast = useToast();
  const [ver, setVer] = useState(0);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function upload() {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      toast.error("Pilih berkas logo terlebih dahulu.");
      return;
    }
    setBusy(true);
    const form = new FormData();
    form.append("logo", file);
    const res = await apiFetch("/api/logo", { method: "POST", body: form }).catch(() => null);
    setBusy(false);
    if (!res || !res.ok) {
      const body = res ? await res.json().catch(() => ({})) : {};
      toast.error((body as { error?: string }).error || "Gagal mengganti logo. Coba lagi.");
      return;
    }
    setVer(Date.now());
    toast.success("Logo berhasil diganti dan langsung berlaku di semua halaman.");
    if (fileRef.current) fileRef.current.value = "";
  }

  async function reset() {
    setBusy(true);
    const res = await apiFetch("/api/logo", { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!res || !res.ok) {
      const body = res ? await res.json().catch(() => ({})) : {};
      toast.error((body as { error?: string }).error || "Gagal mengembalikan logo bawaan. Coba lagi.");
      return;
    }
    setVer(Date.now());
    toast.success("Logo berhasil dikembalikan ke logo bawaan sekolah.");
  }

  return (
    <div className="card">
      <h2>Logo Sekolah</h2>
      <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/api/logo${ver ? `?v=${ver}` : ""}`}
          alt="Logo sekolah yang sedang dipakai"
          width={84}
          height={84}
          style={{ objectFit: "contain", borderRadius: "50%", border: "1px solid var(--line)", background: "#fff" }}
        />
        <div style={{ flex: "1 1 260px" }}>
          <p className="muted" style={{ marginTop: 0 }}>
            Logo ini tampil di halaman depan, halaman masuk, dan bilah
            samping admin &amp; guru. Format PNG, JPG, WEBP, atau SVG,
            maksimal 2 MB. Logo resmi bawaan adalah emblem SMP Cendekia
            Daringan.
          </p>
          <label htmlFor="logo-file">Unggah logo baru</label>
          <input id="logo-file" ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" />
          <div className="actions">
            <button className="btn" onClick={upload} disabled={busy}>
              {busy ? "Menyimpan…" : "Simpan Logo Baru"}
            </button>
            <button className="btn ghost" onClick={reset} disabled={busy}>
              Kembalikan Logo Bawaan
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

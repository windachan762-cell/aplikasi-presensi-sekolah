"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiGet, apiSend } from "@/lib/api";
import { LoadError, SkeletonCards, useFirstLoad } from "@/components/Loading";
import PasswordInput from "@/components/PasswordInput";
import { NavIcon } from "@/components/Shell";
import { useToast } from "@/components/Toast";
import { useProfile } from "@/lib/useProfile";
import { estimateAccess, type Assignment, type EffectiveAccess, type PositionRow, type Profile, type Role, type TeacherPosition } from "@/lib/types";

type TeacherRow = Profile & {
  password?: string;
  access?: EffectiveAccess;
  /** Jumlah riwayat presensi milik data guru ini (dari server) —
   * menentukan pilihan hapus: permanen hanya bila 0. */
  attendance_count?: number;
  /** Nama jabatan guru ini (dari server, /api/profiles) — ditampilkan
   * sebagai chip terpisah dari baris mapel di daftar guru. */
  positions?: string[];
};

/** Baris katalog mapel (data induk) dari /api/subjects. */
type SubjectRow = {
  id: string;
  jenjang: string;
  name: string;
  usedBy: number;
};

const CheckIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
);

/** Pemilih jenjang untuk form tambah mapel: DUA KARTU PILIHAN sejajar
 * (SMP | SMA) yang bisa diketuk — kartu terpilih terisi primary lembut
 * dengan tanda centang. Menggantikan segmen pil agar target ketuknya
 * besar dan pilihan terasa seperti memilih kolom tujuan. */
function JenjangCards({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (j: string) => void;
  label: string;
}) {
  return (
    <div className="jenjang-cards" role="group" aria-label={label}>
      {(["SMP", "SMA"] as const).map((j) => (
        <button
          key={j}
          type="button"
          className={value === j ? "jenjang-card active" : "jenjang-card"}
          aria-pressed={value === j}
          onClick={() => onChange(j)}
        >
          {value === j && <CheckIcon />}
          {j}
        </button>
      ))}
    </div>
  );
}

const XIcon = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
);

const ChevronRight = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
);

const ChevronLeft = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
);

/** Mapel saat ini sebagai DUA PANEL KOLOM sejajar (SMP | SMA):
 * tiap panel berkepala nama jenjang + lencana jumlah, berisi chip
 * mapel jenjang itu (× = hapus bermodal aplikasi) atau teks "Belum
 * ada mapel" bila kosong. Panel yang jenjangnya sedang dipilih di
 * form tambah mapel menerima kelas .highlight sebagai sorotan —
 * admin langsung tahu chip baru akan mendarat di kolom mana. */
function MapelColumns({
  teacher,
  list,
  highlight,
  onDelete,
}: {
  teacher: TeacherRow;
  list: Assignment[];
  highlight: string;
  onDelete: (a: Assignment, teacherName: string) => void;
}) {
  return (
    <div className="mapel-cols">
      {(["SMP", "SMA"] as const).map((j) => {
        const items = list.filter((a) => a.jenjang === j);
        return (
          <section
            key={j}
            className={highlight === j ? "mapel-col highlight" : "mapel-col"}
            aria-label={`Mapel jenjang ${j} ${teacher.full_name}`}
          >
            <div className="mapel-col-head">
              <span className="mapel-col-title">{j}</span>
              <span className="mapel-col-badge">{items.length}</span>
            </div>
            {items.length === 0 ? (
              <div className="mapel-col-empty">Belum ada mapel</div>
            ) : (
              <div className="mapel-chips">
                {items.map((a) => (
                  <span className="mapel-chip" key={a.id}>
                    <span>{a.subject}</span>
                    <button
                      type="button"
                      className="mapel-chip-x"
                      aria-label={`Hapus mapel ${a.jenjang} ${a.subject} dari ${teacher.full_name}`}
                      title="Hapus mapel"
                      onClick={() => onDelete(a, teacher.full_name)}
                    >
                      <XIcon />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * CRUD guru + mapel ajar + akun login.
 * Akun & profil MENYATU (tabel users di Turso): admin membuat akun
 * guru langsung dari sini.
 *
 * Tampilan kini DUA view dalam satu halaman:
 * - DAFTAR: baris bersih bergaya pemilih guru Riwayat Guru (nama tebal,
 *   ringkasan mapel redup, label aksi "Buka" + chevron) — mengetuk
 *   baris membuka halaman edit guru itu.
 * - HALAMAN EDIT (view penuh menggantikan daftar, tombol "‹ Kembali"):
 *   bagian A Ubah Data & Akun Login, bagian B Kelola Mapel (mapel saat
 *   ini berkolom SMP|SMA + form tambah MEMILIH DARI KATALOG: pilih
 *   jenjang dulu, lalu dropdown berisi mapel katalog jenjang itu yang
 *   belum dimiliki guru), bagian C Zona Berbahaya. Mode tambah
 *   memakai halaman yang sama dalam keadaan kosong; setelah simpan
 *   pertama berlanjut di halaman yang sama agar mapel bisa langsung
 *   ditambah.
 */
export default function DataGuruPage() {
  const { configured, profile, access } = useProfile({ requireAdmin: true });
  const toast = useToast();
  // Baris yang tidak boleh diutak-atik admin yang sedang masuk:
  // akunnya sendiri + data guru yang tertaut ke akunnya (server juga
  // menjaga; di UI tombol bahayanya disembunyikan agar tidak mengundang
  // coba).
  const isSelfRow = (t: TeacherRow) =>
    t.id === profile?.id || (!!access?.teacherId && t.id === access.teacherId);
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  // Katalog mapel (data induk dari /api/subjects) — sumber dropdown
  // tambah mapel di Kelola Mapel; diatur admin di Setting Mapel.
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  // Penugasan jabatan per guru + katalog jabatan (data induk dari
  // /api/positions) — sumber dropdown tambah jabatan di Kelola
  // Jabatan; diatur admin di Setting Jabatan. Meniru pola mapel.
  const [teacherPositions, setTeacherPositions] = useState<TeacherPosition[]>([]);
  const [positionsCatalog, setPositionsCatalog] = useState<PositionRow[]>([]);
  // Draf form tambah jabatan PER GURU: nama jabatan katalog terpilih.
  const [posDraft, setPosDraft] = useState<Record<string, string>>({});
  const posDraftFor = (id: string) => posDraft[id] ?? "";
  const setPosDraftFor = (id: string, v: string) =>
    setPosDraft((prev) => ({ ...prev, [id]: v }));
  const posSelectRef = useRef<HTMLSelectElement | null>(null);
  const focusPosSelect = () =>
    requestAnimationFrame(() => posSelectRef.current?.focus());
  const [form, setForm] = useState({ full_name: "", email: "", password: "", role: "guru" as Role, teacher_link: "self", position_allowance: 0 });
  // Baris yang merupakan data guru (teacher_id menunjuk barisnya sendiri) —
  // pilihan tujuan tautan untuk akun lain, mis. akun admin yang mengajar.
  const teacherRows = teachers.filter((t) => t.teacher_id === t.id);
  // Draf form tambah mapel PER GURU, dikunci teacher_id guru yang
  // bersangkutan. LOGIKA JENJANG-DULU: keadaan awal draf SENGAJA tanpa
  // jenjang (jenjang: "") — admin wajib memilih jenjang dulu sebelum
  // dropdown mapel bisa dipilih. `subject` di draf kini berisi NAMA
  // mapel katalog yang dipilih dari dropdown (bukan ketikan bebas).
  const [asgDraft, setAsgDraft] = useState<Record<string, { jenjang: string; subject: string }>>({});
  const draftFor = (id: string) => asgDraft[id] ?? { jenjang: "", subject: "" };
  const setDraft = (id: string, patch: Partial<{ jenjang: string; subject: string }>) =>
    setAsgDraft((prev) => ({ ...prev, [id]: { ...draftFor(id), ...patch } }));
  const resetDraft = (id: string) =>
    setAsgDraft((prev) => ({ ...prev, [id]: { jenjang: "", subject: "" } }));
  // Dropdown mapel di halaman edit (hanya satu yang tampil pada satu
  // waktu) — dirujuk agar selesai menambah mapel fokus kembali ke
  // dropdown untuk pilihan berikutnya.
  const mapelSelectRef = useRef<HTMLSelectElement | null>(null);
  const focusMapelSelect = () =>
    requestAnimationFrame(() => mapelSelectRef.current?.focus());

  // View aktif: daftar (bawaan), halaman edit satu guru, atau halaman
  // tambah guru. Halaman paginasi & saringan daftar TIDAK disentuh
  // selama di halaman edit, jadi kembali ke daftar menampilkan keadaan
  // persis seperti sebelum masuk.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const editingTeacher = editingId ? teachers.find((t) => t.id === editingId) ?? null : null;

  // Nilai nama/email AWAL saat halaman edit dibuka — pembanding untuk
  // mendeteksi perubahan nama/email akun sendiri (wajib konfirmasi
  // kata sandi lewat modal sebelum disimpan).
  const [editOrigin, setEditOrigin] = useState<{ id: string; full_name: string; email: string } | null>(null);
  // Modal konfirmasi perubahan akun.
  const [confirmState, setConfirmState] = useState<{
    id: string;
    oldName: string;
    newName: string;
    oldEmail: string;
    newEmail: string;
  } | null>(null);
  const [confirmPw, setConfirmPw] = useState("");
  const [confirmErr, setConfirmErr] = useState("");
  const [confirmBusy, setConfirmBusy] = useState(false);

  const openEdit = (t: TeacherRow) => {
    resetDraft(t.id);
    setEditOrigin({ id: t.id, full_name: t.full_name, email: t.email || "" });
    setAdding(false);
    setEditingId(t.id);
  };
  const openAdd = () => {
    setEditingId(null);
    setEditOrigin(null);
    setAdding(true);
  };
  const backToList = () => {
    setEditingId(null);
    setEditOrigin(null);
    setAdding(false);
  };

  // Setiap berpindah view, mulai dari atas halaman.
  useEffect(() => {
    if (editingId || adding) window.scrollTo(0, 0);
  }, [editingId, adding]);

  // Saringan status: daftar utama bawaan hanya guru AKTIF; guru
  // nonaktif tampil bila saringan "Nonaktif"/"Semua" dipilih (dengan
  // tanda Nonaktif) dan bisa diaktifkan kembali dari halaman editnya.
  const [filterAktif, setFilterAktif] = useState<"aktif" | "nonaktif" | "semua">("aktif");
  // Pencarian: menyaring berdasarkan nama guru ATAU nama mapel
  // ajarnya. Digabung dengan saringan status; mengetik mengembalikan
  // daftar ke halaman 1.
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const cocokCari = (t: TeacherRow) =>
    q === "" ||
    t.full_name.toLowerCase().includes(q) ||
    assignments.some(
      (a) => a.teacher_id === t.id && a.subject.toLowerCase().includes(q)
    ) ||
    (t.positions ?? []).some((pos) => pos.toLowerCase().includes(q));
  const visibleTeachers = teachers.filter(
    (t) =>
      (filterAktif === "semua" ? true : filterAktif === "aktif" ? t.is_active : !t.is_active) &&
      cocokCari(t)
  );
  const aktifCount = teachers.filter((t) => t.is_active).length;

  // Paginasi daftar guru: tepat 5 guru per halaman dari daftar
  // TERSARING. Halaman aktif dipertahankan setelah kembali dari
  // halaman edit karena state `page` tidak ikut ter-reset.
  const PER_PAGE = 5;
  const [page, setPage] = useState(1);
  const listRef = useRef<HTMLDivElement>(null);
  const totalPages = Math.max(1, Math.ceil(visibleTeachers.length / PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PER_PAGE;
  const pageItems = visibleTeachers.slice(pageStart, pageStart + PER_PAGE);

  // Data menyusut (mis. guru terhapus) sampai halaman aktif hilang →
  // mundur ke halaman terakhir yang masih ada.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const goToPage = (p: number) => {
    setPage(Math.min(Math.max(1, p), totalPages));
    listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Nomor halaman ringkas: semua bila ≤7 halaman, selain itu jendela
  // di sekitar halaman aktif dengan elipsis.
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

  // Ringkasan mapel satu baris untuk baris daftar, format acuan
  // Riwayat Guru: "SMP — TIK · SMA — PKN" (SMP dulu, lalu SMA;
  // alfabetis di dalam jenjang yang sama).
  const mapelSummary = (t: TeacherRow) => {
    const items = assignments
      .filter((a) => a.teacher_id === t.id)
      .sort((a, b) =>
        a.jenjang === b.jenjang ? a.subject.localeCompare(b.subject) : a.jenjang === "SMP" ? -1 : 1
      );
    return items.length ? items.map((a) => `${a.jenjang} — ${a.subject}`).join(" · ") : null;
  };

  // Satu-satunya cara mengubah baris guru di state lokal — berbasis
  // id (bukan indeks) karena daftar yang tampil adalah hasil saringan.
  const upd = (id: string, patch: Partial<TeacherRow>) =>
    setTeachers((prev) => prev.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const load = useCallback(async () => {
    // Inti = daftar guru + penugasan mapelnya. Katalog sekunder
    // (mapel, jabatan) dimuat terpisah dengan degradasi kosong —
    // gagalnya TIDAK boleh mengosongkan seluruh Data Guru (temuan
    // audit 2026-12-07); dropdown katalognya kosong sampai muat
    // ulang berhasil.
    const [{ profiles }, { assignments }] = await Promise.all([
      apiGet<{ profiles: TeacherRow[] }>("/api/profiles"),
      apiGet<{ assignments: Assignment[] }>("/api/assignments"),
    ]);
    setTeachers(profiles);
    setAssignments(assignments);
    const [subjR, tposR, posR] = await Promise.allSettled([
      apiGet<{ subjects: SubjectRow[] }>("/api/subjects"),
      apiGet<{ teacherPositions: TeacherPosition[] }>("/api/teacher-positions"),
      apiGet<{ positions: PositionRow[] }>("/api/positions"),
    ]);
    if (subjR.status === "fulfilled") setSubjects(subjR.value.subjects);
    if (tposR.status === "fulfilled") setTeacherPositions(tposR.value.teacherPositions);
    if (posR.status === "fulfilled") setPositionsCatalog(posR.value.positions);
  }, []);

  const { loading, error, retry } = useFirstLoad(load, configured);

  async function addTeacher(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiSend<{ ok: boolean; id: string }>("/api/profiles", "POST", {
        full_name: form.full_name,
        email: form.email || null,
        password: form.password || undefined,
        role: form.role,
        teacher_id: form.teacher_link === "" ? null : form.teacher_link,
        position_allowance: form.position_allowance,
      });
      toast.success(
        form.email && form.password
          ? "Guru berhasil ditambahkan — aksesnya terdeteksi otomatis dari peran + tautan data guru."
          : "Data guru berhasil ditambahkan — akun login bisa dibuat dari halaman ini dengan mengisi email + sandi, lalu Simpan."
      );
      setForm({ full_name: "", email: "", password: "", role: "guru", teacher_link: "self", position_allowance: 0 });
      // Berlanjut di halaman yang sama sebagai halaman edit guru yang
      // baru dibuat, agar mapel ajarnya bisa langsung ditambah.
      await load().catch(() => null);
      if (res?.id) {
        resetDraft(res.id);
        setAdding(false);
        setEditingId(res.id);
      } else {
        backToList();
      }
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Gagal menambah guru.");
    }
  }

  // Muatan PATCH profil bersama (dipakai simpan biasa & simpan dengan
  // konfirmasi kata sandi).
  const profilePayload = (t: TeacherRow, confirmPassword?: string) => ({
    id: t.id,
    full_name: t.full_name,
    email: t.email,
    role: t.role === "guru" ? "guru" : "admin",
    teacher_id: t.teacher_id ?? null,
    position_allowance: t.position_allowance,
    is_active: t.is_active,
    password: t.password || undefined,
    ...(confirmPassword ? { owner_password: confirmPassword } : {}),
  });

  async function saveTeacher(t: TeacherRow): Promise<boolean> {
    try {
      await apiSend("/api/profiles", "PATCH", profilePayload(t));
      toast.success("Data guru berhasil disimpan.");
      load().catch(() => null);
      return true;
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Gagal menyimpan data guru.");
      load().catch(() => null);
      return false;
    }
  }

  // Tekan Simpan di halaman edit: perubahan nama/email pada akun
  // SENDIRI tidak langsung disimpan — wajib lewat modal konfirmasi
  // kata sandi akun tersebut (server juga mewajibkannya).
  function handleSaveClick(t: TeacherRow) {
    if (t.id === profile?.id && editOrigin && editOrigin.id === t.id) {
      const nameChanged = t.full_name.trim() !== editOrigin.full_name;
      const emailChanged = (t.email || "").trim() !== editOrigin.email;
      if (nameChanged || emailChanged) {
        setConfirmPw("");
        setConfirmErr("");
        setConfirmState({
          id: t.id,
          oldName: editOrigin.full_name,
          newName: t.full_name.trim(),
          oldEmail: editOrigin.email,
          newEmail: (t.email || "").trim(),
        });
        return;
      }
    }
    (async () => {
      if (await saveTeacher(t)) backToList();
    })();
  }

  // Konfirmasi & Simpan dari modal konfirmasi: sandi dikirim HANYA ke
  // endpoint penyimpanan ini; sandi salah → error tampil DI MODAL dan
  // tidak ada yang tersimpan.
  async function confirmSave() {
    if (!confirmState) return;
    const t = teachers.find((x) => x.id === confirmState.id);
    if (!t) {
      setConfirmState(null);
      return;
    }
    setConfirmBusy(true);
    setConfirmErr("");
    try {
      await apiSend("/api/profiles", "PATCH", profilePayload(t, confirmPw));
      toast.success("Data akun berhasil disimpan.");
      setConfirmState(null);
      setConfirmPw("");
      load().catch(() => null);
      backToList();
    } catch (e2) {
      // JANGAN load() di sini: memuat ulang data akan menimpa isian
      // form yang sedang diedit, sehingga percobaan ulang dengan sandi
      // yang benar malah mengirim nilai lama. Cukup tampilkan error di
      // modal; state form dipertahankan apa adanya.
      setConfirmErr(e2 instanceof Error ? e2.message : "Gagal menyimpan perubahan.");
    }
    setConfirmBusy(false);
  }

  // Batal di halaman edit: buang perubahan lokal yang belum disimpan
  // (muat ulang dari server) lalu kembali ke daftar.
  async function cancelEdit() {
    await load().catch(() => null);
    backToList();
  }

  // Mapel katalog untuk jenjang terpilih yang BELUM dimiliki guru t —
  // isi dropdown tambah mapel. Duplikat mustahil dari UI karena yang
  // sudah dimiliki tidak ditawarkan; penjaga server /api/assignments
  // tetap menjadi lapis terakhir.
  const catalogFor = (t: TeacherRow, jenjang: string) =>
    subjects.filter((s) => s.jenjang === jenjang);
  const availableFor = (t: TeacherRow, jenjang: string) => {
    const owned = new Set(
      assignments
        .filter((a) => a.teacher_id === t.id && a.jenjang === jenjang)
        .map((a) => a.subject.trim().toLowerCase())
    );
    return catalogFor(t, jenjang).filter((s) => !owned.has(s.name.trim().toLowerCase()));
  };

  // Tambah mapel untuk guru yang sedang diedit dari KATALOG: nama
  // diambil persis dari pilihan dropdown. Penjaga alur jenjang-dulu:
  // tanpa jenjang / tanpa pilihan, penambahan ditolak dengan pesan
  // yang jelas (tombol Tambah memang nonaktif dalam keadaan itu).
  async function addAssignmentFor(t: TeacherRow) {
    const d = draftFor(t.id);
    const subject = d.subject;
    if (!d.jenjang) {
      toast.error(`Pilih jenjang dulu (SMP atau SMA) sebelum menambah mapel untuk ${t.full_name}.`);
      return;
    }
    if (!subject) {
      toast.error(`Pilih mapel dulu dari daftar untuk ${t.full_name}.`);
      return;
    }
    try {
      await apiSend("/api/assignments", "POST", { teacher_id: t.id, jenjang: d.jenjang, subject });
      toast.success(`Mapel berhasil ditambahkan: ${d.jenjang} — ${subject} untuk ${t.full_name}.`);
      // Dropdown kembali ke placeholder, jenjang tetap terpilih, fokus
      // kembali ke dropdown — admin bisa langsung memilih berikutnya.
      setDraft(t.id, { subject: "" });
      focusMapelSelect();
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Gagal menambah mapel.");
    }
    load().catch(() => null);
  }

  // ---------- Hapus mapel: konfirmasi modal aplikasi ----------
  const [mapelDel, setMapelDel] = useState<{ a: Assignment; teacherName: string } | null>(null);
  const [mapelBusy, setMapelBusy] = useState(false);

  async function doDeleteAssignment() {
    if (!mapelDel) return;
    const { a, teacherName } = mapelDel;
    setMapelBusy(true);
    try {
      await apiSend("/api/assignments", "DELETE", { id: a.id });
      toast.success(`Mapel berhasil dihapus: ${a.jenjang} — ${a.subject} dari ${teacherName}.`);
      setMapelDel(null);
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Gagal menghapus mapel.");
    }
    setMapelBusy(false);
    load().catch(() => null);
  }

  // ---------- Kelola Jabatan (meniru Kelola Mapel, tanpa jenjang) ----------
  // Jabatan katalog yang BELUM dimiliki guru t — isi dropdown tambah
  // jabatan. Duplikat mustahil dari UI; penjaga server
  // /api/teacher-positions tetap menjadi lapis terakhir.
  const availablePositionsFor = (t: TeacherRow) => {
    const owned = new Set(
      teacherPositions
        .filter((p) => p.teacher_id === t.id)
        .map((p) => p.position.trim().toLowerCase())
    );
    return positionsCatalog.filter((p) => !owned.has(p.name.trim().toLowerCase()));
  };

  async function addPositionFor(t: TeacherRow) {
    const position = posDraftFor(t.id);
    if (!position) {
      toast.error(`Pilih jabatan dulu dari daftar untuk ${t.full_name}.`);
      return;
    }
    try {
      await apiSend("/api/teacher-positions", "POST", { teacher_id: t.id, position });
      toast.success(`Jabatan berhasil ditambahkan: ${position} untuk ${t.full_name}.`);
      // Dropdown kembali ke placeholder & fokus kembali — admin bisa
      // langsung memilih berikutnya (pola Kelola Mapel).
      setPosDraftFor(t.id, "");
      focusPosSelect();
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Gagal menambah jabatan.");
    }
    load().catch(() => null);
  }

  // ---------- Hapus jabatan guru: konfirmasi modal aplikasi ----------
  const [jabatanDel, setJabatanDel] = useState<{ p: TeacherPosition; teacherName: string } | null>(null);
  const [jabatanBusy, setJabatanBusy] = useState(false);

  async function doDeleteTeacherPosition() {
    if (!jabatanDel) return;
    const { p, teacherName } = jabatanDel;
    setJabatanBusy(true);
    try {
      await apiSend("/api/teacher-positions", "DELETE", { id: p.id });
      toast.success(`Jabatan berhasil dihapus: ${p.position} dari ${teacherName}.`);
      setJabatanDel(null);
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Gagal menghapus jabatan.");
    }
    setJabatanBusy(false);
    load().catch(() => null);
  }

  // ---------- Hapus / nonaktifkan / aktifkan guru ----------
  const [danger, setDanger] = useState<TeacherRow | null>(null);
  const [dangerBusy, setDangerBusy] = useState(false);

  async function setGuruStatus(t: TeacherRow, aktif: boolean) {
    try {
      await apiSend("/api/profiles/status", "POST", { id: t.id, aktif });
      toast.success(
        aktif
          ? `${t.full_name} diaktifkan kembali — akunnya bisa masuk lagi.`
          : `${t.full_name} dinonaktifkan — akunnya tidak bisa masuk lagi, riwayatnya tetap tersimpan.`
      );
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Gagal mengubah status guru.");
    }
    load().catch(() => null);
  }

  async function doDeactivate() {
    if (!danger) return;
    setDangerBusy(true);
    await setGuruStatus(danger, false);
    setDangerBusy(false);
    setDanger(null);
    // Guru kini nonaktif — kembali ke daftar (ia tampil di saringan
    // Nonaktif/Semua).
    backToList();
  }

  async function doDeletePermanent() {
    if (!danger) return;
    setDangerBusy(true);
    try {
      await apiSend("/api/profiles", "DELETE", { id: danger.id });
      toast.success(`${danger.full_name} berhasil dihapus permanen.`);
      setDanger(null);
      backToList();
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Gagal menghapus guru.");
    }
    setDangerBusy(false);
    load().catch(() => null);
  }

  // ---------- Lencana ringkas untuk baris daftar & kepala halaman edit ----------
  const renderBadges = (t: TeacherRow, accessLabel: string) => (
    <span className="gp-badges">
      {accessLabel !== "Guru" && <span className="role-chip">{accessLabel}</span>}
      {!t.is_active && <span className="pill rejected">Nonaktif</span>}
      <span className={t.totp_enabled ? "pill approved" : "pill pending"}>
        {t.totp_enabled ? "2FA aktif" : "2FA belum aktif"}
      </span>
    </span>
  );

  const modals = (
    <>
      {/* ---------- Modal hapus mapel (pengganti confirm() bawaan) ---------- */}
      {mapelDel && (
        <div className="sheet-backdrop" onClick={() => !mapelBusy && setMapelDel(null)}>
          <div className="sheet-panel" role="dialog" aria-modal="true" aria-label="Hapus mapel" onClick={(e) => e.stopPropagation()}>
            <h2>Hapus mapel ini?</h2>
            <p>
              Mapel <b>{mapelDel.a.jenjang} — {mapelDel.a.subject}</b> akan dihapus
              dari daftar mapel ajar <b>{mapelDel.teacherName}</b>. Presensi yang
              sudah tercatat dengan mapel ini tidak ikut terhapus.
            </p>
            <div className="actions" style={{ marginTop: 16 }}>
              <button type="button" className="btn ghost" disabled={mapelBusy} onClick={() => setMapelDel(null)}>Batal</button>
              <button type="button" className="btn danger" disabled={mapelBusy} onClick={doDeleteAssignment}>
                {mapelBusy ? "Menghapus…" : "Hapus Mapel"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- Modal hapus jabatan guru ---------- */}
      {jabatanDel && (
        <div className="sheet-backdrop" onClick={() => !jabatanBusy && setJabatanDel(null)}>
          <div className="sheet-panel" role="dialog" aria-modal="true" aria-label="Hapus jabatan guru" onClick={(e) => e.stopPropagation()}>
            <h2>Hapus jabatan ini?</h2>
            <p>
              Jabatan <b>{jabatanDel.p.position}</b> akan dihapus dari daftar
              jabatan <b>{jabatanDel.teacherName}</b>. Jabatan di katalog
              Setting Jabatan tidak ikut terhapus.
            </p>
            <div className="actions" style={{ marginTop: 16 }}>
              <button type="button" className="btn ghost" disabled={jabatanBusy} onClick={() => setJabatanDel(null)}>Batal</button>
              <button type="button" className="btn danger" disabled={jabatanBusy} onClick={doDeleteTeacherPosition}>
                {jabatanBusy ? "Menghapus…" : "Hapus Jabatan"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- Modal konfirmasi perubahan akun ---------- */}
      {confirmState && (
        <div className="sheet-backdrop" onClick={() => !confirmBusy && setConfirmState(null)}>
          <div className="sheet-panel" role="dialog" aria-modal="true" aria-label="Konfirmasi perubahan akun" onClick={(e) => e.stopPropagation()}>
            <h2>Konfirmasi Perubahan Akun</h2>
            <p>
              Anda mengubah nama atau email akun ini. Demi keamanan,
              perubahan ini wajib dikonfirmasi dengan kata sandi akun ini.
            </p>
            <div style={{ margin: "10px 0" }}>
              {confirmState.newName !== confirmState.oldName && (
                <p style={{ margin: "4px 0" }}>
                  Nama: <b>{confirmState.oldName}</b> → <b>{confirmState.newName}</b>
                </p>
              )}
              {confirmState.newEmail !== confirmState.oldEmail && (
                <p style={{ margin: "4px 0" }}>
                  Email: <b>{confirmState.oldEmail || "—"}</b> → <b>{confirmState.newEmail || "—"}</b>
                </p>
              )}
            </div>
            <label htmlFor="confirm-pw">Kata sandi akun ini</label>
            <PasswordInput
              id="confirm-pw"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              autoComplete="current-password"
              placeholder="Masukkan kata sandi akun ini"
            />
            {confirmErr && (
              <p className="muted" role="alert" style={{ color: "var(--error, #b3261e)", marginTop: 8 }}>
                {confirmErr}
              </p>
            )}
            <div className="actions" style={{ marginTop: 16 }}>
              <button type="button" className="btn ghost" disabled={confirmBusy} onClick={() => setConfirmState(null)}>Batal</button>
              <button type="button" className="btn" disabled={confirmBusy || !confirmPw} onClick={confirmSave}>
                {confirmBusy ? "Menyimpan…" : "Konfirmasi & Simpan"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- Modal hapus / nonaktifkan guru ---------- */}
      {danger && (
        <div className="sheet-backdrop" onClick={() => !dangerBusy && setDanger(null)}>
          <div className="sheet-panel" role="dialog" aria-modal="true" aria-label="Hapus atau nonaktifkan guru" onClick={(e) => e.stopPropagation()}>
            <h2>{danger.is_active ? "Hapus / Nonaktifkan Guru" : "Hapus Permanen Guru"}</h2>
            <p style={{ marginBottom: 8 }}><b>{danger.full_name}</b></p>
            {(danger.attendance_count ?? 0) > 0 ? (
              <p>
                Guru ini memiliki <b>{danger.attendance_count} riwayat presensi</b>,
                jadi <b>tidak bisa dihapus permanen</b> — riwayat dan rekapnya harus
                tetap tersimpan. Pilihan yang aman adalah <b>menonaktifkan</b>:
                akunnya tidak bisa masuk lagi dan hilang dari pemilih, tetapi
                riwayatnya tetap terbaca di Riwayat Guru dan bisa diaktifkan
                kembali kapan saja.
              </p>
            ) : (
              <p>
                Guru ini <b>belum memiliki riwayat presensi</b>, jadi bisa dihapus
                permanen. Penghapusan permanen akan membuang data guru, mapel
                ajar, dan akun loginnya — <b>tidak bisa dikembalikan</b>. Atau
                nonaktifkan saja bila masih mungkin dibutuhkan lagi.
              </p>
            )}
            <div className="actions" style={{ marginTop: 16 }}>
              <button type="button" className="btn ghost" disabled={dangerBusy} onClick={() => setDanger(null)}>Batal</button>
              {danger.is_active && (
                <button type="button" className="btn" disabled={dangerBusy} onClick={doDeactivate}>
                  {dangerBusy ? "Memproses…" : "Nonaktifkan"}
                </button>
              )}
              {(danger.attendance_count ?? 0) === 0 && (
                <button type="button" className="btn danger" disabled={dangerBusy} onClick={doDeletePermanent}>
                  {dangerBusy ? "Memproses…" : "Hapus Permanen"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );

  /* ==================== VIEW: HALAMAN EDIT GURU ==================== */
  if (editingId) {
    const t = editingTeacher;
    return (
      <>
        <div className="guru-wrap guru-edit">
          <button type="button" className="btn ghost edit-back" onClick={cancelEdit}>
            <ChevronLeft /> Kembali
          </button>
          {!t ? (
            <div className="card">
              <p className="muted" style={{ margin: 0 }}>Data guru tidak ditemukan. Ketuk <b>Kembali</b> untuk melihat daftar guru.</p>
            </div>
          ) : (
            <>
              <div className="edit-head">
                <h2 className="edit-name">{t.full_name}</h2>
                <div className="edit-chips">
                  {renderBadges(t, (t.access ?? estimateAccess(t)).label)}
                  <span className="muted edit-email">{t.email || "Belum ada email akun"} • {t.attendance_count ?? 0} riwayat presensi</span>
                </div>
                <div className="actions" style={{ marginTop: 10 }}>
                  <Link className="btn ghost small" href={`/admin/slip?guru=${t.id}`}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <NavIcon name="wallet" size={16} /> Slip Gaji
                    </span>
                  </Link>
                </div>
              </div>

              <div className="card">
                <h2>Ubah Data &amp; Akun Login</h2>
                <div className="edit-grid">
                  <div className="span2">
                    <label htmlFor="edit-nama">Nama Guru</label>
                    <input id="edit-nama" value={t.full_name} onChange={(e) => upd(t.id, { full_name: e.target.value })} />
                  </div>
                  <div>
                    <label htmlFor="edit-email">Email Akun</label>
                    <input id="edit-email" type="email" value={t.email || ""} placeholder="nama@yayasan.sch.id" onChange={(e) => upd(t.id, { email: e.target.value })} />
                  </div>
                  <div>
                    <label htmlFor="edit-sandi">Sandi Awal</label>
                    <PasswordInput id="edit-sandi" placeholder={t.email ? "••••••••" : "Buat sandi"} value={t.password || ""} onChange={(e) => upd(t.id, { password: e.target.value })} autoComplete="new-password" />
                    <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Isi hanya bila ingin mengganti sandi / membuat akun — kosongkan bila tidak berubah.</div>
                  </div>
                  <div>
                    <label htmlFor="edit-jenis">Peran Akun</label>
                    <select id="edit-jenis" value={t.role === "guru" ? "guru" : "admin"} onChange={(e) => upd(t.id, { role: e.target.value as Role })}>
                      <option value="guru">Guru</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edit-tunj">Tunjangan (Rp/bln)</label>
                    <input id="edit-tunj" type="number" min={0} value={t.position_allowance} onChange={(e) => upd(t.id, { position_allowance: Number(e.target.value) })} />
                  </div>
                  <div className="span2">
                    <label htmlFor="edit-tautan">Tautan data guru</label>
                    <select id="edit-tautan" value={t.teacher_id ?? ""} onChange={(e) => upd(t.id, { teacher_id: e.target.value === "" ? null : e.target.value })}>
                      <option value="">Tidak tertaut ke data guru</option>
                      <option value={t.id}>Data guru baris ini sendiri</option>
                      {teacherRows.filter((x) => x.id !== t.id).map((x) => (
                        <option key={x.id} value={x.id}>Tautkan ke: {x.full_name}{x.is_active ? "" : " (nonaktif)"}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <label className="edit-active">
                  <input type="checkbox" checked={t.is_active} style={{ width: "auto" }} onChange={(e) => upd(t.id, { is_active: e.target.checked })} />
                  Akun aktif (diizinkan masuk aplikasi)
                </label>
                <div className="edit-actions">
                  <button type="button" className="btn ghost" onClick={cancelEdit}>Batal</button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => handleSaveClick(t)}
                  >
                    Simpan
                  </button>
                </div>
              </div>

              <div className="card">
                <h2>Kelola Mapel</h2>
                <h3 className="mapel-sec-label">Mapel Saat Ini</h3>
                <MapelColumns
                  teacher={t}
                  list={assignments.filter((a) => a.teacher_id === t.id)}
                  highlight={draftFor(t.id).jenjang}
                  onDelete={(a, name) => setMapelDel({ a, teacherName: name })}
                />
                <h3 className="mapel-sec-label">Tambah Mapel</h3>
                <form
                  className="mapel-add-form"
                  onSubmit={(e) => { e.preventDefault(); addAssignmentFor(t); }}
                >
                  <JenjangCards
                    value={draftFor(t.id).jenjang}
                    onChange={(j) => { setDraft(t.id, { jenjang: j, subject: "" }); focusMapelSelect(); }}
                    label={`Jenjang mapel baru untuk ${t.full_name}`}
                  />
                  <div className="mapel-add-line">
                    <select
                      ref={mapelSelectRef}
                      aria-label={`Pilih mapel katalog untuk ${t.full_name}`}
                      value={draftFor(t.id).subject}
                      disabled={!draftFor(t.id).jenjang || availableFor(t, draftFor(t.id).jenjang).length === 0}
                      onChange={(e) => setDraft(t.id, { subject: e.target.value })}
                    >
                      <option value="">
                        {draftFor(t.id).jenjang ? "Pilih mapel…" : "Pilih jenjang dulu"}
                      </option>
                      {availableFor(t, draftFor(t.id).jenjang).map((s) => (
                        <option key={s.id} value={s.name}>{s.name}</option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      className="btn ghost"
                      disabled={!draftFor(t.id).jenjang || !draftFor(t.id).subject}
                    >
                      Tambah
                    </button>
                  </div>
                  {draftFor(t.id).jenjang && catalogFor(t, draftFor(t.id).jenjang).length === 0 && (
                    <div className="mapel-catalog-note">
                      <span className="muted">Belum ada mapel untuk jenjang ini.</span>
                      <Link className="btn ghost" href="/admin/mapel">Ke Setting Mapel</Link>
                    </div>
                  )}
                  {draftFor(t.id).jenjang &&
                    catalogFor(t, draftFor(t.id).jenjang).length > 0 &&
                    availableFor(t, draftFor(t.id).jenjang).length === 0 && (
                      <p className="muted mapel-catalog-note-text">
                        Semua mapel {draftFor(t.id).jenjang} sudah dimiliki guru ini.
                      </p>
                    )}
                </form>
              </div>

              <div className="card">
                <h2>Kelola Jabatan</h2>
                <h3 className="mapel-sec-label">Jabatan Saat Ini</h3>
                {teacherPositions.filter((p) => p.teacher_id === t.id).length === 0 ? (
                  <div className="mapel-col-empty">Belum ada jabatan</div>
                ) : (
                  <div className="mapel-chips">
                    {teacherPositions
                      .filter((p) => p.teacher_id === t.id)
                      .map((p) => (
                        <span className="mapel-chip" key={p.id}>
                          <span>{p.position}</span>
                          <button
                            type="button"
                            className="mapel-chip-x"
                            aria-label={`Hapus jabatan ${p.position} dari ${t.full_name}`}
                            title="Hapus jabatan"
                            onClick={() => setJabatanDel({ p, teacherName: t.full_name })}
                          >
                            <XIcon />
                          </button>
                        </span>
                      ))}
                  </div>
                )}
                <h3 className="mapel-sec-label">Tambah Jabatan</h3>
                <form
                  className="mapel-add-form"
                  onSubmit={(e) => { e.preventDefault(); addPositionFor(t); }}
                >
                  <div className="mapel-add-line">
                    <select
                      ref={posSelectRef}
                      aria-label={`Pilih jabatan katalog untuk ${t.full_name}`}
                      value={posDraftFor(t.id)}
                      disabled={availablePositionsFor(t).length === 0}
                      onChange={(e) => setPosDraftFor(t.id, e.target.value)}
                    >
                      <option value="">Pilih jabatan…</option>
                      {availablePositionsFor(t).map((p) => (
                        <option key={p.id} value={p.name}>{p.name}</option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      className="btn ghost"
                      disabled={!posDraftFor(t.id)}
                    >
                      Tambah
                    </button>
                  </div>
                  {positionsCatalog.length === 0 && (
                    <div className="mapel-catalog-note">
                      <span className="muted">Belum ada jabatan di katalog.</span>
                      <Link className="btn ghost" href="/admin/jabatan">Ke Setting Jabatan</Link>
                    </div>
                  )}
                  {positionsCatalog.length > 0 && availablePositionsFor(t).length === 0 && (
                    <p className="muted mapel-catalog-note-text">
                      Semua jabatan di katalog sudah dimiliki guru ini.
                    </p>
                  )}
                </form>
              </div>

              <div className="card">
                <h2>Zona Berbahaya</h2>
                {isSelfRow(t) ? (
                  <p className="muted" style={{ margin: 0 }}>
                    Ini akun Anda sendiri (atau data guru yang tertaut ke akun Anda),
                    jadi tidak bisa dinonaktifkan atau dihapus dari sini.
                  </p>
                ) : (
                  <>
                    <div className="danger-actions">
                      {t.is_active ? (
                        <button type="button" className="btn ghost btn-danger-text" onClick={() => setDanger(t)}>
                          Nonaktifkan Guru
                        </button>
                      ) : (
                        <button type="button" className="btn" onClick={() => setGuruStatus(t, true)}>
                          Aktifkan Kembali
                        </button>
                      )}
                      <button type="button" className="btn danger" onClick={() => setDanger(t)}>
                        Hapus Guru
                      </button>
                    </div>
                    <p className="muted" style={{ marginBottom: 0 }}>
                      Menonaktifkan membuat akun tidak bisa masuk lagi, tetapi riwayat
                      presensinya tetap tersimpan dan bisa diaktifkan kembali kapan
                      saja. Hapus permanen hanya tersedia bila guru belum memiliki
                      riwayat presensi.
                    </p>
                  </>
                )}
              </div>
            </>
          )}
        </div>
        {modals}
      </>
    );
  }

  /* ==================== VIEW: TAMBAH GURU ==================== */
  if (adding) {
    return (
      <>
        <div className="guru-wrap guru-edit">
          <button type="button" className="btn ghost edit-back" onClick={backToList}>
            <ChevronLeft /> Kembali
          </button>
          <div className="edit-head">
            <h2 className="edit-name">Tambah Guru</h2>
            <p className="muted" style={{ margin: "6px 0 0" }}>
              Setelah guru tersimpan, halaman ini berlanjut ke data guru tersebut
              agar mapel ajarnya bisa langsung ditambah.
            </p>
          </div>
          <div className="card">
            <h2>Data &amp; Akun Login</h2>
            <form onSubmit={addTeacher}>
              <div className="edit-grid">
                <div className="span2">
                  <label htmlFor="tambah-nama">Nama guru (persis daftar yayasan)</label>
                  <input id="tambah-nama" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="tambah-email">Email Akun</label>
                  <input id="tambah-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="tambah-sandi">Sandi Awal</label>
                  <PasswordInput id="tambah-sandi" minLength={8} placeholder="Buat sandi" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" />
                  <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Boleh dikosongkan dulu — akun login bisa dibuat belakangan dari halaman edit guru.</div>
                </div>
                <div>
                  <label htmlFor="tambah-peran">Peran Akun</label>
                  <select id="tambah-peran" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
                    <option value="guru">Guru</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="tambah-tunj">Tunjangan (Rp/bln)</label>
                  <input id="tambah-tunj" type="number" min={0} value={form.position_allowance} onChange={(e) => setForm({ ...form, position_allowance: Number(e.target.value) })} />
                </div>
                <div className="span2">
                  <label htmlFor="tambah-tautan">Tautan data guru</label>
                  <select id="tambah-tautan" value={form.teacher_link} onChange={(e) => setForm({ ...form, teacher_link: e.target.value })}>
                    <option value="self">Data guru baru ini (barisnya sendiri)</option>
                    <option value="">Tidak tertaut ke data guru</option>
                    {teacherRows.map((x) => (
                      <option key={x.id} value={x.id}>Tautkan ke data guru: {x.full_name}{x.is_active ? "" : " (nonaktif)"}</option>
                    ))}
                  </select>
                </div>
              </div>
              <p className="muted" style={{ marginBottom: 0 }}>
                Akses <b>terdeteksi otomatis</b>: akun Admin yang tertaut ke data guru
                otomatis bisa membuka panel admin <b>dan</b> presensi mengajar — tidak
                perlu memilih peran &ldquo;Admin+Guru&rdquo; secara manual.
              </p>
              <div className="edit-actions">
                <button type="button" className="btn ghost" onClick={backToList}>Batal</button>
                <button className="btn" type="submit">Simpan &amp; Lanjutkan</button>
              </div>
            </form>
          </div>
        </div>
        {modals}
      </>
    );
  }

  /* ==================== VIEW: DAFTAR GURU ==================== */
  return (
    <>
      <div className="guru-wrap">
        <div className="card" ref={listRef}>
          <h2>Daftar guru ({teachers.length})</h2>
          <p className="muted" style={{ marginTop: -6 }}>Ketuk baris guru untuk mengubah data, akun login, dan mapel ajarnya.</p>
          <div className="guru-search">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></svg>
            <input
              type="search"
              aria-label="Cari guru berdasarkan nama atau mapel"
              placeholder="Cari nama guru atau mapel..."
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPage(1); }}
            />
          </div>
          <div className="filter-seg" role="group" aria-label="Saring guru berdasarkan status">
            {(
              [
                ["aktif", "Aktif", aktifCount],
                ["nonaktif", "Nonaktif", teachers.length - aktifCount],
                ["semua", "Semua", teachers.length],
              ] as const
            ).map(([v, name, count]) => (
              <button
                key={v}
                type="button"
                className={filterAktif === v ? "active" : ""}
                aria-pressed={filterAktif === v}
                onClick={() => { setFilterAktif(v); setPage(1); }}
              >
                {name}
                <span className="seg-count">({count})</span>
              </button>
            ))}
          </div>
          <button type="button" className="btn guru-add-btn" onClick={openAdd}>
            + Tambah Guru
          </button>
          {!loading && !error && visibleTeachers.length === 0 && (
            <p className="muted" style={{ marginTop: 12 }}>
              {q !== ""
                ? `Tidak ada guru yang cocok dengan pencarian "${query.trim()}".`
                : filterAktif === "nonaktif"
                  ? "Tidak ada guru nonaktif."
                  : filterAktif === "aktif"
                    ? "Tidak ada guru aktif."
                    : "Belum ada data guru."}
            </p>
          )}
          {loading && <SkeletonCards rows={5} />}
          {error && <LoadError message={error} onRetry={retry} />}
          {!loading && !error && pageItems.length > 0 && (
            <div className="guru-pick-list guru-rows">
              {pageItems.map((t) => {
                const access = t.access ?? estimateAccess(t);
                const summary = mapelSummary(t);
                return (
                  <button
                    key={t.id}
                    type="button"
                    className="guru-pick guru-row"
                    onClick={() => openEdit(t)}
                    aria-label={`Ubah data ${t.full_name}`}
                  >
                    <span className="gp-main">
                      <span className="gp-name">
                        <span className="gp-name-text">{t.full_name}</span>
                        {renderBadges(t, access.label)}
                      </span>
                      <span className="gp-sub">{summary ?? "Belum ada mapel ajar"}</span>
                      {(t.positions ?? []).length > 0 && (
                        <span className="gp-positions">
                          {(t.positions ?? []).map((pos) => (
                            <span className="gp-pos-chip" key={pos}>{pos}</span>
                          ))}
                        </span>
                      )}
                    </span>
                    <span className="gp-open">Buka</span>
                    <span className="gp-arrow" aria-hidden="true">
                      <ChevronRight />
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {!loading && !error && visibleTeachers.length > 0 && (
            <nav className="pagination" aria-label="Halaman daftar guru">
              <div className="page-info muted">
                Menampilkan {pageStart + 1}–{pageStart + pageItems.length} dari {visibleTeachers.length} guru · Halaman {currentPage} dari {totalPages}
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
        </div>
      </div>
      {modals}
    </>
  );
}

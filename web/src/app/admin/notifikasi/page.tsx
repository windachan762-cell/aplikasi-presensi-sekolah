"use client";
import { useEffect, useState } from "react";
import { apiGet, apiSend } from "@/lib/api";
import { useProfile } from "@/lib/useProfile";
import Petunjuk from "@/components/Petunjuk";
import { useToast } from "@/components/Toast";
import { tanggalWaktuWIB } from "@/lib/format";

interface MetaFirebase {
  project_id: string;
  client_email: string;
  updated_at: string | null;
}

interface JenisResp {
  key: string;
  label: string;
  deskripsi: string;
  penerima: string;
  aktif: boolean;
}

interface GuruPilihan {
  id: string;
  nama: string;
  perangkat: number;
}

interface NotifikasiResp {
  firebase: MetaFirebase | null;
  master: boolean;
  jenis: JenisResp[];
  guru: GuruPilihan[];
  perangkat: { guru: number; semua: number };
  message?: string;
}

type PenerimaKhusus = "perangkat" | "guru" | "semua" | "satu";

const OPSI_PENERIMA: { key: PenerimaKhusus; label: string; sub: string }[] = [
  {
    key: "perangkat",
    label: "Semua Perangkat",
    sub: "Semua HP yang memasang APK v1.8+ dan pernah membukanya — termasuk yang belum login (dikirim lewat topik Firebase).",
  },
  {
    key: "guru",
    label: "Semua Guru",
    sub: "Perangkat terdaftar milik semua guru aktif.",
  },
  {
    key: "semua",
    label: "Semua Pengguna",
    sub: "Perangkat terdaftar milik semua akun aktif, termasuk admin.",
  },
  {
    key: "satu",
    label: "Satu Guru Tertentu",
    sub: "Hanya perangkat milik guru yang dipilih.",
  },
];

function Saklar({
  aktif,
  label,
  disabled,
  onToggle,
}: {
  aktif: boolean;
  label: string;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="saklar"
      role="switch"
      aria-checked={aktif}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
    >
      <span className="rel" />
    </button>
  );
}

/**
 * NOTIFIKASI PUSH (khusus admin) — empat kartu:
 * 1. Koneksi Firebase: tempel Service Account JSON dari Firebase
 *    Console; server menyimpannya di tabel firebase_config (BUKAN
 *    settings) dan halaman ini hanya pernah menerima metadata
 *    tersamar (project_id + client_email).
 * 2. Jenis Notifikasi: saklar induk + satu saklar per jenis.
 * 3. Kirim Notifikasi Khusus: pesan bebas admin ke Semua Perangkat
 *    (topik FCM), Semua Guru, Semua Pengguna, atau satu guru —
 *    tindakan manual, tidak digerbang saklar per jenis.
 * 4. Kirim Uji: push percobaan ke perangkat admin sendiri —
 *    mengabaikan saklar, untuk membuktikan koneksi bekerja.
 */
export default function NotifikasiAdminPage() {
  useProfile({ requireAdmin: true });
  const toast = useToast();
  const [dimuat, setDimuat] = useState(false);
  const [firebase, setFirebase] = useState<MetaFirebase | null>(null);
  const [master, setMaster] = useState(true);
  const [jenis, setJenis] = useState<JenisResp[]>([]);
  const [guruList, setGuruList] = useState<GuruPilihan[]>([]);
  const [perangkat, setPerangkat] = useState({ guru: 0, semua: 0 });
  const [jsonText, setJsonText] = useState("");
  const [sibuk, setSibuk] = useState("");
  const [hasilUji, setHasilUji] = useState("");
  const [judulKhusus, setJudulKhusus] = useState("");
  const [isiKhusus, setIsiKhusus] = useState("");
  const [penerimaKhusus, setPenerimaKhusus] = useState<PenerimaKhusus>("perangkat");
  const [guruKhususId, setGuruKhususId] = useState("");
  const [konfirmasiKhusus, setKonfirmasiKhusus] = useState(false);
  const [hasilKhusus, setHasilKhusus] = useState("");

  function terapkan(d: NotifikasiResp) {
    setFirebase(d.firebase);
    setMaster(d.master);
    setJenis(d.jenis);
    setGuruList(d.guru || []);
    setPerangkat(d.perangkat || { guru: 0, semua: 0 });
    setDimuat(true);
  }

  useEffect(() => {
    apiGet<NotifikasiResp>("/api/admin/notifikasi")
      .then(terapkan)
      .catch(() => setDimuat(true));
  }, []);

  useEffect(() => {
    if (!konfirmasiKhusus) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setKonfirmasiKhusus(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [konfirmasiKhusus]);

  async function kirim(body: Record<string, unknown>, kunciSibuk: string) {
    setSibuk(kunciSibuk);
    try {
      const d = await apiSend<NotifikasiResp>("/api/admin/notifikasi", "POST", body);
      terapkan(d);
      if (d.message) toast.success(d.message);
      return d;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menjalankan aksi. Coba lagi.");
      return null;
    } finally {
      setSibuk("");
    }
  }

  const simpanFirebase = async () => {
    const d = await kirim({ aksi: "simpan-firebase", json: jsonText }, "simpan");
    if (d) setJsonText("");
  };

  const hapusFirebase = () =>
    kirim({ aksi: "hapus-firebase" }, "hapus");

  const toggle = (key: string, nilai: boolean) =>
    kirim({ aksi: "toggle", jenis: key, nilai }, `toggle-${key}`);

  async function uji() {
    setSibuk("uji");
    setHasilUji("");
    try {
      const d = await apiSend<NotifikasiResp>("/api/admin/notifikasi", "POST", { aksi: "uji" });
      terapkan(d);
      setHasilUji(d.message || "Notifikasi uji terkirim.");
    } catch (e) {
      setHasilUji(e instanceof Error ? e.message : "Notifikasi uji gagal terkirim.");
    } finally {
      setSibuk("");
    }
  }

  async function kirimKhusus() {
    setKonfirmasiKhusus(false);
    setSibuk("khusus");
    setHasilKhusus("");
    try {
      const d = await apiSend<NotifikasiResp>("/api/admin/notifikasi", "POST", {
        aksi: "kirim-khusus",
        judul: judulKhusus.trim(),
        isi: isiKhusus.trim(),
        penerima: penerimaKhusus,
        ...(penerimaKhusus === "satu" ? { guruId: guruKhususId } : {}),
      });
      terapkan(d);
      setHasilKhusus(d.message || "Notifikasi terkirim.");
      setJudulKhusus("");
      setIsiKhusus("");
    } catch (e) {
      setHasilKhusus(e instanceof Error ? e.message : "Notifikasi gagal terkirim.");
    } finally {
      setSibuk("");
    }
  }

  const guruTerpilih = guruList.find((g) => g.id === guruKhususId) || null;
  const labelPenerimaKhusus =
    penerimaKhusus === "satu" && guruTerpilih
      ? `Satu guru: ${guruTerpilih.nama}`
      : OPSI_PENERIMA.find((o) => o.key === penerimaKhusus)?.label || "";
  const jumlahPerangkatKonfirmasi =
    penerimaKhusus === "perangkat"
      ? "Tidak dihitung per perangkat — Firebase menyebarkan ke semua perangkat berlangganan topik."
      : penerimaKhusus === "guru"
        ? `${perangkat.guru} perangkat terdaftar`
        : penerimaKhusus === "semua"
          ? `${perangkat.semua} perangkat terdaftar`
          : `${guruTerpilih?.perangkat ?? 0} perangkat terdaftar`;
  const khususSiap =
    judulKhusus.trim().length > 0 &&
    isiKhusus.trim().length > 0 &&
    (penerimaKhusus !== "satu" || guruKhususId !== "");

  const adaSibuk = sibuk !== "";

  return (
    <div>
      <div className="card">
        <h2>Koneksi Firebase</h2>
        {dimuat && firebase ? (
          <p className="muted" style={{ marginTop: 0 }}>
            Status: <b style={{ color: "var(--acc)" }}>Terhubung</b> — proyek{" "}
            <b>{firebase.project_id}</b> · {firebase.client_email}
            {firebase.updated_at ? (
              <> · disimpan {tanggalWaktuWIB(firebase.updated_at)} WIB</>
            ) : null}
          </p>
        ) : (
          <p className="muted" style={{ marginTop: 0 }}>
            Status: <b>Belum diatur</b> — notifikasi push tidak akan terkirim
            sampai Service Account Firebase disimpan di sini.
          </p>
        )}
        <Petunjuk
          steps={[
            <>
              Buka <b>Firebase Console</b> (firebase.google.com) dengan akun
              Google sekolah, lalu buka proyek aplikasi ini.
            </>,
            <>
              Klik ikon gerigi → <b>Project settings</b> → tab{" "}
              <b>Service accounts</b>.
            </>,
            <>
              Klik <b>Generate new private key</b> → <b>Generate key</b>. Sebuah
              berkas <b>.json</b> akan terunduh — itulah kuncinya.
            </>,
            <>
              Buka berkas itu, salin <b>seluruh isinya</b>, tempel ke kolom di
              bawah, lalu tekan <b>Simpan Kunci Firebase</b>.
            </>,
          ]}
        />
        <p className="muted">
          <b>Penting:</b> berkas Service Account adalah kunci rahasia server —
          jangan dibagikan ke siapa pun dan jangan dikirim lewat chat. Kunci
          yang ditempel di sini disimpan di tabel khusus di server yang tidak
          bisa dibaca akun guru maupun admin lain lewat aplikasi, dan tidak
          pernah ditampilkan lagi; halaman ini hanya menunjukkan nama proyek
          dan email layanannya.
        </p>
        <label htmlFor="sa-json">Service Account JSON</label>
        <textarea
          id="sa-json"
          rows={6}
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          placeholder='{"type": "service_account", "project_id": "...", ...}'
          autoComplete="off"
          spellCheck={false}
        />
        <div style={{ display: "flex", gap: "var(--sp-3)", flexWrap: "wrap", marginTop: 12 }}>
          <button
            type="button"
            className="btn"
            disabled={adaSibuk || !jsonText.trim()}
            onClick={simpanFirebase}
          >
            {sibuk === "simpan" ? "Menyimpan…" : "Simpan Kunci Firebase"}
          </button>
          {firebase && (
            <button
              type="button"
              className="btn danger"
              disabled={adaSibuk}
              onClick={hapusFirebase}
            >
              {sibuk === "hapus" ? "Menghapus…" : "Hapus Kunci"}
            </button>
          )}
        </div>
      </div>

      <div className="card">
        <h2>Jenis Notifikasi</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Matikan hanya jenis yang tidak diperlukan, atau matikan semuanya
          lewat saklar induk. Perubahan langsung berlaku untuk pengiriman
          berikutnya.
        </p>
        <div className="saklar-row">
          <div className="saklar-teks">
            <b>Semua Notifikasi (saklar induk)</b>
            <span>
              Bila dimatikan, TIDAK ADA notifikasi push yang terkirim — apa pun
              keadaan saklar per jenis di bawah.
            </span>
          </div>
          <Saklar
            aktif={master}
            label="Semua notifikasi"
            disabled={adaSibuk}
            onToggle={() => toggle("__master", !master)}
          />
        </div>
        {jenis.map((j) => (
          <div className="saklar-row" key={j.key}>
            <div className="saklar-teks">
              <b>{j.label}</b>
              <span>
                {j.deskripsi} Penerima: {j.penerima}.
              </span>
            </div>
            <Saklar
              aktif={j.aktif}
              label={j.label}
              disabled={adaSibuk || !master}
              onToggle={() => toggle(j.key, !j.aktif)}
            />
          </div>
        ))}
        {!master && (
          <p className="muted">
            Saklar per jenis sedang tidak berlaku karena saklar induk mati.
          </p>
        )}
      </div>

      <div className="card">
        <h2>Kirim Notifikasi Khusus</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Tulis pengumuman Anda sendiri dan kirim sebagai notifikasi push —
          misalnya pengumuman libur, perubahan jadwal, atau info penting
          lainnya.
        </p>
        <Petunjuk
          steps={[
            <>
              Isi <b>Judul</b> (maksimal 80 karakter) dan <b>Isi Pesan</b>{" "}
              (maksimal 300 karakter) — persis seperti yang akan tampil di HP
              penerima.
            </>,
            <>
              Pilih <b>Penerima</b>: <b>Semua Perangkat</b> menjangkau semua HP
              yang memasang APK v1.8+ dan pernah membukanya minimal sekali,
              walau belum login; <b>Semua Guru</b> dan <b>Semua Pengguna</b>{" "}
              memakai perangkat yang terdaftar saat pemiliknya masuk lewat
              APK; <b>Satu Guru Tertentu</b> hanya mengirim ke guru yang
              dipilih.
            </>,
            <>
              Tekan <b>Kirim Notifikasi</b>, periksa ringkasannya pada lembar
              konfirmasi, lalu tekan <b>Kirim Sekarang</b>. Hasil pengiriman
              (terkirim / gagal / penerima tanpa perangkat) dilaporkan apa
              adanya di bawah kartu ini.
            </>,
            <>
              Pengiriman khusus adalah tindakan manual admin:{" "}
              <b>tidak dipengaruhi saklar per jenis</b> di kartu Jenis
              Notifikasi. Syaratnya: kunci Firebase sudah tersimpan di kartu
              Koneksi Firebase, saklar induk menyala, dan penerima memakai{" "}
              <b>APK v1.8</b> agar perangkatnya terdaftar. Versi APK lama tidak
              bisa dijangkau cara apa pun.
            </>,
          ]}
        />
        <label htmlFor="khusus-judul">Judul</label>
        <input
          id="khusus-judul"
          type="text"
          maxLength={80}
          value={judulKhusus}
          onChange={(e) => setJudulKhusus(e.target.value)}
          placeholder="cth. Pengumuman Libur Semester"
          autoComplete="off"
        />
        <div className="khusus-hitung">{judulKhusus.length}/80</div>
        <label htmlFor="khusus-isi">Isi Pesan</label>
        <textarea
          id="khusus-isi"
          rows={4}
          maxLength={300}
          value={isiKhusus}
          onChange={(e) => setIsiKhusus(e.target.value)}
          placeholder="cth. Sekolah libur tanggal 20–27 Desember. Presensi dibuka kembali tanggal 28 Desember."
        />
        <div className="khusus-hitung">{isiKhusus.length}/300</div>
        <label>Penerima</label>
        <div role="radiogroup" aria-label="Penerima notifikasi">
          {OPSI_PENERIMA.map((o) => (
            <button
              key={o.key}
              type="button"
              role="radio"
              aria-checked={penerimaKhusus === o.key}
              className={`khusus-opsi${penerimaKhusus === o.key ? " selected" : ""}`}
              onClick={() => setPenerimaKhusus(o.key)}
            >
              <span className="khusus-opsi-main">
                <span className="khusus-opsi-label">{o.label}</span>
                <span className="khusus-opsi-sub">{o.sub}</span>
              </span>
              {penerimaKhusus === o.key && (
                <span className="periode-check" aria-hidden="true">
                  ✓
                </span>
              )}
            </button>
          ))}
        </div>
        {penerimaKhusus === "satu" && (
          <>
            <label htmlFor="khusus-guru">Pilih Guru</label>
            <select
              id="khusus-guru"
              value={guruKhususId}
              onChange={(e) => setGuruKhususId(e.target.value)}
            >
              <option value="">— Pilih guru —</option>
              {guruList.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nama} ({g.perangkat} perangkat)
                </option>
              ))}
            </select>
          </>
        )}
        <div style={{ marginTop: 14 }}>
          <button
            type="button"
            className="btn"
            disabled={adaSibuk || !khususSiap}
            onClick={() => setKonfirmasiKhusus(true)}
          >
            Kirim Notifikasi
          </button>
        </div>
        {hasilKhusus && (
          <p className="muted" style={{ marginBottom: 0 }}>
            {hasilKhusus}
          </p>
        )}
      </div>

      <div className="card">
        <h2>Kirim Uji</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Mengirim satu notifikasi percobaan ke perangkat <b>Anda sendiri</b>{" "}
          (akun admin ini) untuk membuktikan koneksi Firebase bekerja. Uji ini
          mengabaikan saklar di atas, tetapi tetap membutuhkan kunci Firebase
          tersimpan dan aplikasi dibuka lewat APK yang sudah mendukung
          notifikasi di HP Anda.
        </p>
        <button type="button" className="btn" disabled={adaSibuk} onClick={uji}>
          {sibuk === "uji" ? "Mengirim…" : "Kirim Notifikasi Uji ke HP Saya"}
        </button>
        {hasilUji && (
          <p className="muted" style={{ marginBottom: 0 }}>
            {hasilUji}
          </p>
        )}
      </div>

      {konfirmasiKhusus && (
        <div
          className="sheet-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setKonfirmasiKhusus(false);
          }}
        >
          <div
            className="sheet-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Konfirmasi kirim notifikasi khusus"
          >
            <h2>Kirim Notifikasi Ini?</h2>
            <p style={{ marginTop: 0 }}>
              <b>Judul:</b> {judulKhusus.trim()}
            </p>
            <p>
              <b>Isi:</b> {isiKhusus.trim()}
            </p>
            <p>
              <b>Penerima:</b> {labelPenerimaKhusus}
            </p>
            <p className="muted">
              <b>Perangkat terdaftar saat ini:</b> {jumlahPerangkatKonfirmasi}
            </p>
            <div className="sheet-actions">
              <button
                type="button"
                className="btn ghost"
                onClick={() => setKonfirmasiKhusus(false)}
              >
                Batal
              </button>
              <button type="button" className="btn" onClick={kirimKhusus}>
                Kirim Sekarang
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

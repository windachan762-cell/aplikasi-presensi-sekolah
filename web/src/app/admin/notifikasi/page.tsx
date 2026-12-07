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

interface NotifikasiResp {
  firebase: MetaFirebase | null;
  master: boolean;
  jenis: JenisResp[];
  message?: string;
}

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
 * NOTIFIKASI PUSH (khusus admin) — tiga kartu:
 * 1. Koneksi Firebase: tempel Service Account JSON dari Firebase
 *    Console; server menyimpannya di tabel firebase_config (BUKAN
 *    settings) dan halaman ini hanya pernah menerima metadata
 *    tersamar (project_id + client_email).
 * 2. Jenis Notifikasi: saklar induk + satu saklar per jenis.
 * 3. Kirim Uji: push percobaan ke perangkat admin sendiri —
 *    mengabaikan saklar, untuk membuktikan koneksi bekerja.
 */
export default function NotifikasiAdminPage() {
  useProfile({ requireAdmin: true });
  const toast = useToast();
  const [dimuat, setDimuat] = useState(false);
  const [firebase, setFirebase] = useState<MetaFirebase | null>(null);
  const [master, setMaster] = useState(true);
  const [jenis, setJenis] = useState<JenisResp[]>([]);
  const [jsonText, setJsonText] = useState("");
  const [sibuk, setSibuk] = useState("");
  const [hasilUji, setHasilUji] = useState("");

  function terapkan(d: NotifikasiResp) {
    setFirebase(d.firebase);
    setMaster(d.master);
    setJenis(d.jenis);
    setDimuat(true);
  }

  useEffect(() => {
    apiGet<NotifikasiResp>("/api/admin/notifikasi")
      .then(terapkan)
      .catch(() => setDimuat(true));
  }, []);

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
    </div>
  );
}

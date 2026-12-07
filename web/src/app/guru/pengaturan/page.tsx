"use client";
import { useCallback, useState } from "react";
import { apiGet, apiSend } from "@/lib/api";
import { LoadError, useFirstLoad } from "@/components/Loading";
import { useProfile } from "@/lib/useProfile";
import TotpSetup from "@/components/TotpSetup";
import TtdSetup from "@/components/TtdSetup";
import PasswordInput from "@/components/PasswordInput";
import Petunjuk from "@/components/Petunjuk";
import { useToast } from "@/components/Toast";
import type { PasswordChangeRequest } from "@/lib/types";
import { tanggalDariWaktuWIB } from "@/lib/format";

/**
 * Pengaturan akun GURU sendiri:
 * - Autentikasi 2 faktor (TotpSetup): pindai QR atau tempel kode manual.
 * - Ganti kata sandi lewat ALUR PENGAJUAN: guru mengajukan, sandi TIDAK
 *   langsung diganti — sandi lama tetap berlaku selama menunggu, dan
 *   sandi baru aktif hanya setelah admin meng-ACC dari Akun & Keamanan
 *   (API /api/admin/password-requests menerapkan hash baru + mencabut
 *   sesi lama guru). Status pengajuan yang menunggu tampil di sini.
 * Halaman ini menggantikan menu lama "Ganti Sandi & 2FA"
 * (/guru/ganti-sandi kini mengalihkan ke sini).
 */
export default function PengaturanGuruPage() {
  const { profile, configured } = useProfile({ requireTeach: true });
  const toast = useToast();
  const [newPassword, setNewPassword] = useState("");
  const [note, setNote] = useState("");
  const [done, setDone] = useState(false);
  const [mine, setMine] = useState<PasswordChangeRequest[]>([]);

  const loadMine = useCallback(async () => {
    const { requests } = await apiGet<{ requests: PasswordChangeRequest[] }>("/api/password-requests");
    setMine(requests);
  }, []);
  const firstLoad = useFirstLoad(loadMine, !!profile && configured);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    try {
      await apiSend("/api/password-requests", "POST", {
        newPassword,
        note: note || undefined,
      });
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Pengajuan gagal terkirim. Coba lagi.");
      return;
    }
    toast.success("Pengajuan ganti sandi berhasil dikirim — menunggu ACC admin.");
    setDone(true);
    loadMine().catch(() => null);
  }

  const pending = mine.find((m) => m.status === "pending");

  return (
    <>
      <div className="card">
        <h2>Ajukan penggantian kata sandi</h2>
        <Petunjuk
          steps={[
            <>
              Ketik <b>kata sandi baru</b> yang Anda inginkan (minimal 8
              karakter); tambahkan catatan untuk admin bila perlu.
            </>,
            <>
              Tekan <b>Kirim Pengajuan</b> — pengajuan terkirim ke admin dan
              berstatus <b>Menunggu ACC</b>.
            </>,
            <>
              Selama menunggu, <b>kata sandi lama Anda tetap berlaku</b>. Sandi
              baru aktif hanya setelah admin meng-ACC — silakan hubungi admin
              untuk meminta ACC.
            </>,
          ]}
        />
        {done || pending ? (
          <div className="notice">
            Pengajuan terkirim dan <b>menunggu ACC admin</b>.{" "}
            <b>Silakan hubungi admin web untuk meminta ACC penggantian sandi Anda.</b>{" "}
            Kata sandi lama Anda tetap berlaku sampai pengajuan di-ACC.
          </div>
        ) : (
          <form onSubmit={submit}>
            <p className="muted" style={{ marginTop: 0 }}>
              Sandi baru tidak langsung aktif — wajib di-ACC admin web terlebih dahulu
              demi keamanan akun guru.
            </p>
            <label htmlFor="baru">Kata sandi baru yang diajukan</label>
            <PasswordInput id="baru" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
            <label htmlFor="catatan">Catatan untuk admin (tidak wajib)</label>
            <input id="catatan" value={note} onChange={(e) => setNote(e.target.value)} placeholder="cth. HP ganti, minta sandi direset" />
            <button className="btn" style={{ marginTop: 16 }}>Kirim Pengajuan</button>
          </form>
        )}
        {firstLoad.error && (
          <div style={{ marginTop: 16 }}>
            <LoadError message={firstLoad.error} onRetry={firstLoad.retry} />
          </div>
        )}
        {mine.length > 0 && (
          <>
            <h2 style={{ marginTop: 22 }}>Pengajuan saya</h2>
            <div className="table-scroll">
            <table className="data">
              <tbody>
                {mine.map((m) => (
                  <tr key={m.id}>
                    <td>{tanggalDariWaktuWIB(m.created_at)}</td>
                    <td>
                      <span className={`pill ${m.status === "pending" ? "pending" : m.status === "approved" ? "approved" : "rejected"}`}>
                        {m.status === "pending" ? "Menunggu ACC" : m.status === "approved" ? "Di-ACC — sandi baru aktif" : "Ditolak"}
                      </span>
                    </td>
                    <td className="muted">{m.admin_note || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>
      <div className="card">
        <h2>Autentikasi 2 faktor (2FA)</h2>
        <TotpSetup enabled={Boolean(profile?.totp_enabled)} />
      </div>
      <div className="card">
        <h2>TTD Digital</h2>
        <TtdSetup />
      </div>
    </>
  );
}

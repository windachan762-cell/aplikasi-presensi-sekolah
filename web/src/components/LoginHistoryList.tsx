import { inisialNama, waktuLogin } from "@/lib/format";

/**
 * Daftar baris RIWAYAT LOGIN — komponen bersama kartu "Riwayat
 * Login" di Beranda admin dan kartu "Riwayat Login Saya" di bagian
 * paling bawah Beranda Guru, supaya kedua daftar tampil persis sama:
 * avatar inisial, nama tebal (+ lencana "Sesi ini"), nama perangkat
 * semibold + pil jenis perangkat + penanda "via Aplikasi", baris
 * "{browser} · {os}", lalu IP LENGKAP (font mono, boleh membungkus
 * — IPv6 panjang tidak boleh terpotong) · waktu login ramah WIB.
 * Bukan tombol — murni tampilan.
 */
export interface LoginHistoryEntry {
  id: string;
  name: string | null;
  email: string | null;
  ip: string | null;
  device_label: string | null;
  device_name: string | null;
  device_type: string | null;
  browser: string | null;
  os: string | null;
  via_app: boolean;
  created_at: string;
  current: boolean;
}

export default function LoginHistoryList({
  entries,
}: {
  entries: LoginHistoryEntry[];
}) {
  return (
    <div className="login-rows">
      {entries.map((e) => (
        <div className="login-row" key={e.id}>
          <span className="who-avatar" aria-hidden="true">
            {inisialNama(e.name)}
          </span>
          <span className="login-main">
            <span className="login-top">
              <span className="login-name">{e.name || "—"}</span>
              {e.current && <span className="pill live">Sesi ini</span>}
            </span>
            <span className="login-device-line">
              <span className="login-device">
                {e.device_name || e.device_label || "Perangkat tidak dikenal"}
              </span>
              {e.device_type && (
                <span className="login-type">{e.device_type}</span>
              )}
              {e.via_app && <span className="login-app">via Aplikasi</span>}
            </span>
            {(e.browser || e.os) && (
              <span className="login-meta">
                {[e.browser, e.os].filter(Boolean).join(" · ")}
              </span>
            )}
            <span className="login-meta mono login-ip">
              {e.ip || "IP tidak diketahui"} · {waktuLogin(e.created_at)}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}

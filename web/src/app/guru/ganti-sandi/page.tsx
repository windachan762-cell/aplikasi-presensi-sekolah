import { redirect } from "next/navigation";

/**
 * Rute lama "Ganti Sandi & 2FA" — isinya kini menjadi halaman
 * Pengaturan Guru. Rute ini dipertahankan hidup sebagai pengalihan
 * agar tidak ada tautan lama (penanda, riwayat, APK) yang mati.
 */
export default function GantiSandiPage() {
  redirect("/guru/pengaturan");
}

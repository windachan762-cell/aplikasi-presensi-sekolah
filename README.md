# Aplikasi Presensi Sekolah

Backup lengkap **Web Presensi & Gaji Guru YPP Iqomatur Risalah** — aplikasi presensi
guru wajib foto bukti dengan perhitungan honor/gaji per JP, dipakai SMP & SMA di
bawah Yayasan Iqomatur Risalah (Bondowoso). Repo ini **privat** dan berfungsi
sebagai cadangan: seluruh kode sumber web, proyek APK Android, skema database,
dan panduan penggunaan ada di sini.

Produksi berjalan di:

- https://presensi.andxinstore.eu.org
- https://absensi-guru-normabs-projects.vercel.app

## Tumpukan teknologi

- **Web**: Next.js (App Router) + TypeScript, dideploy ke **Vercel**
- **Database**: **Turso** (libSQL/SQLite) — database produksi bernama
  `data-absensi-guru`
- **Foto bukti & TTD**: **Vercel Blob** (privat)
- **Login**: buatan sendiri — email + sandi (bcrypt), 2FA TOTP, sesi cookie
- **Dokumen**: slip gaji PDF (pdfkit), rekap Excel persis format DH sekolah
- **APK**: pembungkus WebView Android (package `id.yppiqomatur.absensi`)

## Struktur repo

| Folder | Isi |
| --- | --- |
| `web/` | Seluruh sumber aplikasi web (folder `src/` adalah kode Next.js; `turso/` berisi skema & migrasi database; `scripts/` berisi skrip bantu, mis. pembuat akun admin pertama) |
| `apk/` | Proyek Android Studio, `Absensi.apk` siap pasang, dan `absensi-release.jks` (keystore penanda tangan APK) |
| `panduan/` | Panduan Penggunaan resmi (PDF) untuk admin & guru |

## Cara membangun ulang / deploy dari backup ini

1. **Database**: buat database Turso baru, lalu terapkan `web/turso/schema.sql`.
   Setelah itu terapkan berkas `web/turso/migration-*.sql` **berurutan menurut
   tanggal pada nama berkas**. `web/turso/seed.sql` berisi data awal contoh
   (17 guru + 33 mapel) dan aman dijalankan ulang (`INSERT OR IGNORE`).
2. **Vercel**: buat proyek baru dari repo ini dengan *root directory* = `web`,
   framework **Next.js**. Buat juga **Blob store** (Storage → Blob) dan hubungkan
   ke proyek.
3. **Variabel lingkungan** (isi nilainya di dashboard Vercel — nama saja yang
   dicatat di sini, nilai asli TIDAK disimpan di repo):
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
   - `BLOB_READ_WRITE_TOKEN`
   - `AUTH_SECRET`
   - `CRON_SECRET`
4. **Akun admin pertama**: jalankan `web/scripts/buat-admin.mjs` (interaktif,
   membaca kredensial database dari `.env.local` yang Anda buat sendiri).
5. **APK**: buka folder `apk/` di Android Studio, atau pakai `Absensi.apk` yang
   sudah jadi. Untuk menandatangani rilis baru dibutuhkan `absensi-release.jks`
   (ada di repo) **dan kata sandinya** — sandi keystore disimpan pemilik secara
   terpisah di luar repo (lihat Catatan keamanan). Berkas `keystore.properties`
   dibuat ulang secara lokal dari sandi tersebut.

## Backup & restore data

- **Data berjalan** (guru, presensi, honor, pengaturan) dibackup dari dalam
  aplikasi: menu **Backup & Data** di panel admin menghasilkan satu berkas JSON.
  Berkas JSON itu **tidak** disimpan di repo ini.
- Restore dilakukan dari halaman yang sama; berkas backup lama tetap diterima.
- Repo ini menyimpan **struktur** database (skema + migrasi + seed), bukan isi
  data produksi.

## Catatan keamanan — berkas yang SENGAJA tidak diupload

Berkas-berkas berikut tidak pernah masuk repo karena berisi rahasia atau hanya
relevan di mesin lokal. Bila memulihkan dari backup ini, buat ulang berkas
tersebut secara lokal:

- Semua berkas `.env*` (token Turso, token Blob, rahasia sesi) — nilainya ada
  di dashboard Vercel/Turso milik pemilik.
- `apk/KEYSTORE.txt` dan `apk/keystore.properties` — berisi kata sandi keystore;
  disimpan pemilik terpisah dari repo ini.
- `apk/local.properties` — jalur SDK Android di mesin pembangun.
- `node_modules/`, `.next/`, hasil build (`apk/manual-build/`, folder `build/`),
  basis data lokal uji, dan berkas `*.log`.

`web/src/lib/auth-token.ts` memuat frasa cadangan penanda tangan sesi yang
berupa kalimat placeholder pengembang (bukan rahasia asli); di produksi nilai
`AUTH_SECRET` dari variabel lingkungan selalu dipakai.

## Riwayat backup

- 7 Des 2026 — backup lengkap pertama (web + APK + panduan, 22 halaman).

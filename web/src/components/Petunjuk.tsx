/**
 * Kotak PETUNJUK bernomor — pola instruksi yang sama di seluruh aplikasi:
 * wadah lembut primary-container, judul "PETUNJUK", dan langkah-langkah
 * pendek dengan lencana nomor lingkaran. Dipakai di dekat formulir yang
 * dijelaskan (ganti sandi, aktivasi 2FA, dst.).
 *
 * PENTING: isi tiap langkah dibungkus SATU <span class="petunjuk-text">.
 * Baris <li> adalah flex (lencana ::before + teks); tanpa bungkus ini,
 * setiap run teks dan <b> di dalam langkah menjadi item flex terpisah
 * sehingga kalimat pecah menjadi kolom-kolom sempit (bug yang terlihat
 * di Pengaturan Guru). Dengan bungkus tunggal, <strong>/<b> menyatu
 * inline dan paragraf mengalir normal.
 */
export default function Petunjuk({ steps }: { steps: React.ReactNode[] }) {
  return (
    <div className="petunjuk">
      <div className="petunjuk-title">Petunjuk</div>
      <ol>
        {steps.map((s, i) => (
          <li key={i}>
            <span className="petunjuk-text">{s}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

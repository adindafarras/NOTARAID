// Landing page publik. Terhubung ke: context/AuthContext.jsx
import { Link } from "react-router-dom";
import {
  Camera,
  Package,
  LineChart,
  FileCheck,
  ScanLine,
  TrendingUp,
  Check,
  FileText,
  BarChart3,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import logoNotaraid from "../../assets/logonotaraid.svg";
import "./LandingPage.css";

const FEATURES = [
  {
    icon: Camera,
    title: "Scan Nota Otomatis",
    desc: "Upload foto nota pembelian, OCR langsung mengekstrak informasi nota pembelian.",
  },
  {
    icon: Package,
    title: "Manajemen Produk",
    desc: "Kelola stok, harga jual, dan markup setiap produk dari satu tempat yang mudah digunakan hemat waktu.",
  },
  {
    icon: LineChart,
    title: "Analisis Potensi Laba",
    desc: "Pantau potensi laba, biaya operasional, dan margin keuntungan usaha",
  },
  {
    icon: FileCheck,
    title: "Riwayat Audit Lengkap",
    desc: "Semua transaksi tercatat rapi. Validasi data dengan sistem human-in-the-loop yang transparan",
  },
];

const TECH_CARDS = [
  {
    badge: "TEKNOLOGI UTAMA",
    icon: ScanLine,
    title: "OCR Otomatis",
    desc: "Cukup lakukan pemindaian atau unggah nota belanja, sistem AI akan otomatis mengekstrak, menyusun, dan menyediakan fitur verifikasi data secara manual untuk akurasi yang optimal.",
    checklist: [
      "Baca nota belanja otomatis dari foto",
      "Ekstraksi item, jumlah, dan harga secara instan",
      "Validasi data dengan sistem human-in-the-loop",
      "Hemat waktu dibanding input manual",
    ],
  },
  {
    badge: "ANALISIS CERDAS",
    icon: TrendingUp,
    title: "Prediksi Tren Laba",
    desc: "Sistem menganalisis riwayat transaksi memakai regresi linier untuk memproyeksikan tren dan potensi laba warungmu ke depan.",
    checklist: [
      "Analisis tren laba dari riwayat transaksi",
      "Prediksi potensi laba periode berikutnya",
      "Bantu ambil keputusan bisnis lebih tepat",
      "Visualisasi grafik yang mudah dipahami",
    ],
  },
];

const STEPS = [
  {
    number: "01",
    icon: Camera,
    title: "Foto Nota Belanja",
    desc: "Ambil atau unggah foto nota belanja dari supplier.",
  },
  {
    number: "02",
    icon: FileText,
    title: "Sistem Baca Otomatis (OCR)",
    desc: "AI OCR langsung membaca dan menyusun data belanja secara otomatis dan rapi. Kemudian verifikasi data dengan sistem human-in-the-loop.",
  },
  {
    number: "03",
    icon: BarChart3,
    title: "Lihat Insight & Prediksi",
    desc: "Buka dashboard untuk lihat prediksi laba, tren, dan rekomendasi harga jual.",
  },
];

export default function LandingPage() {
  const { currentUser } = useAuth();

  const ctaTarget = currentUser ? "/dashboard" : "/register";
  const ctaLabel = currentUser ? "Dashboard →" : "Mulai Sekarang →";

  return (
    <div className="landing-page">
      <nav className="landing-nav">
        <img src={logoNotaraid} alt="NOTARAID" className="landing-logo-img" />
        <div className="landing-nav-actions">
          {currentUser ? (
            <Link to="/dashboard" className="landing-btn-filled">
              Dashboard
            </Link>
          ) : (
            <>
              <Link to="/login" className="landing-btn-outline">Masuk</Link>
              <Link to="/register" className="landing-btn-filled">Daftar</Link>
            </>
          )}
        </div>
      </nav>

      <header className="landing-hero">
        <h2>
          Kelola Warungmu <span className="highlight">Lebih Pintar</span> dengan NOTARAID
        </h2>
        <p>
          Dari scan nota otomatis hingga analisis potensi laba, semua yang kamu butuhkan
          untuk menjalankan warung dengan efisien, ada di sini.
        </p>
        <p className="hero-disclaimer">
          NOTARAID adalah alat pencatatan &amp; analisis belanja dari nota, tidak termasuk dalam POS.
        </p>
        <Link to={ctaTarget} className="landing-btn-filled btn-large">
          {ctaLabel}
        </Link>
      </header>

      <section className="landing-features" id="fitur">
        <h3>Fitur Unggulan</h3>
        <p className="features-subtitle">
          Dirancang khusus untuk kebutuhan warung dan toko kelontong Indonesia.
        </p>

        <div className="features-grid">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div className="feature-card" key={f.title}>
                <div className="feature-icon-box">
                  <Icon size={20} strokeWidth={2} />
                </div>
                <h4>{f.title}</h4>
                <p>{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="landing-tech" id="teknologi">
        <h3>Ditenagai Teknologi AI</h3>
        <p className="features-subtitle">
          Dua teknologi cerdas yang bekerja di balik layar NOTARAID.
        </p>

        <div className="tech-grid">
          {TECH_CARDS.map((t) => {
            const Icon = t.icon;
            return (
              <div className="tech-card" key={t.title}>
                <span className="tech-badge">{t.badge}</span>
                <div className="feature-icon-box tech-icon-box">
                  <Icon size={22} strokeWidth={2} />
                </div>
                <h4>{t.title}</h4>
                <p>{t.desc}</p>
                <ul className="tech-checklist">
                  {t.checklist.map((item) => (
                    <li key={item}>
                      <Check size={16} strokeWidth={2.5} />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <section className="landing-steps" id="alur">
        <p className="steps-eyebrow">CARA KERJA</p>
        <h3>Alur Pemakaian NOTARAID</h3>
        <p className="features-subtitle">
          Tiga langkah sederhana, dari foto nota sampai insight laba.
        </p>

        <div className="steps-grid">
          {STEPS.map((s) => {
            const Icon = s.icon;
            return (
              <div className="step-card" key={s.number}>
                <span className="step-number">{s.number}</span>
                <div className="feature-icon-box step-icon-box">
                  <Icon size={22} strokeWidth={2} />
                </div>
                <h4>{s.title}</h4>
                <p>{s.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="landing-cta-secondary">
        <h3>Siap kelola warungmu lebih pintar?</h3>
        <Link to={ctaTarget} className="landing-btn-filled btn-large">
          {ctaLabel}
        </Link>
      </section>

      <footer className="landing-footer-main">
        <div className="footer-columns">
          <div className="footer-col footer-col-brand">
            <img src={logoNotaraid} alt="NOTARAID" className="footer-logo-img" />
            <p className="footer-tagline">Kelola warungmu lebih pintar, mulai dari nota.</p>
            <p className="footer-disclaimer">
              NOTARAID adalah alat pencatatan &amp; analisis belanja, bukan sistem kasir (POS).
            </p>
          </div>

          <div className="footer-col">
            <h5>Navigasi</h5>
            <ul>
              <li><a href="#fitur">Fitur Unggulan</a></li>
              <li><a href="#teknologi">Teknologi AI</a></li>
              <li><a href="#alur">Alur Pemakaian</a></li>
              <li><Link to="/login">Masuk</Link></li>
              <li><Link to="/register">Daftar</Link></li>
            </ul>
          </div>

          <div className="footer-col">
            <h5>Cara Penggunaan</h5>
            <ol className="footer-steps">
              <li>Foto nota belanja dari supplier</li>
              <li>Sistem otomatis baca &amp; rapikan datanya</li>
              <li>Lihat prediksi laba &amp; insight di dashboard</li>
            </ol>
          </div>
        </div>

        <div className="footer-bottom">© 2026 NOTARAID. All rights reserved.</div>
      </footer>
    </div>
  );
}

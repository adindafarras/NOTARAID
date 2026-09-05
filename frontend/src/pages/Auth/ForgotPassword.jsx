// Halaman lupa sandi. Terhubung ke: firebaseConfig.js
import { useState } from "react";
import { Link } from "react-router-dom";
import { sendPasswordResetEmail } from "firebase/auth";
import { auth } from "../../firebaseConfig";
import "./Auth.css";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState(""); // "", "sent", "error"
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatus("");
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email);
      setStatus("sent");
    } catch (err) {
      // Selalu tampil "sent" (tidak membedakan error) supaya email terdaftar tidak bisa dicek orang lain.
      setStatus("sent");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h2 className="auth-logo">NOTARAID</h2>
        <h3>Lupa Sandi?</h3>
        <p className="auth-subtitle">
          Masukkan email kamu, kami akan kirim link untuk reset sandi.
        </p>

        {status === "sent" ? (
          <p className="auth-success">
            Kalau email kamu terdaftar, link reset sandi sudah dikirim. Cek inbox atau folder spam.
          </p>
        ) : (
          <form onSubmit={handleSubmit}>
            <label>Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />

            <button type="submit" className="auth-btn" disabled={loading}>
              {loading ? "Mengirim..." : "Kirim Link Reset"}
            </button>
          </form>
        )}

        <p className="auth-footer">
          <Link to="/login">Kembali ke Masuk</Link>
        </p>
      </div>
    </div>
  );
}

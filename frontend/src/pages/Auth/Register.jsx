// Halaman registrasi akun baru. Terhubung ke: firebaseConfig.js, components/PasswordInput.jsx
import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { createUserWithEmailAndPassword } from "firebase/auth";
import { auth } from "../../firebaseConfig";
import PasswordInput from "../../components/PasswordInput";
import "./Auth.css";

export default function Register() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (password !== confirmPassword) {
      setError("Konfirmasi sandi tidak cocok");
      return;
    }

    setLoading(true);
    try {
      await createUserWithEmailAndPassword(auth, email, password);
      navigate("/setup");
    } catch (err) {
      setError(mapFirebaseError(err.code));
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card auth-card-register">
        <h2 className="auth-logo">NOTARAID</h2>
        <h3>Selamat datang!</h3>
        <p className="auth-subtitle">Daftar ke akun NOTARAID</p>

        <form onSubmit={handleSubmit}>
          <label>Email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          <PasswordInput
            label="Sandi"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
          />

          <PasswordInput
            label="Konfirmasi Sandi"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />

          {error && <p className="auth-error">{error}</p>}

          <button type="submit" className="auth-btn" disabled={loading}>
            {loading ? "Memproses..." : "Daftar"}
          </button>
        </form>

        <p className="auth-footer">
          Sudah punya akun? <Link to="/login">Masuk di sini</Link>
        </p>
      </div>
    </div>
  );
}

// Terjemahkan kode error Firebase Auth jadi pesan berbahasa Indonesia.
function mapFirebaseError(code) {
  switch (code) {
    case "auth/email-already-in-use":
      return "Email sudah terdaftar";
    case "auth/weak-password":
      return "Sandi minimal 6 karakter";
    case "auth/invalid-email":
      return "Format email tidak valid";
    default:
      return "Terjadi kesalahan, coba lagi";
  }
}

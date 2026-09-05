// Halaman onboarding isi nama warung (sebelum masuk dashboard). Terhubung ke: context/AuthContext.jsx, services/api.js
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import api from "../../services/api";
import "./Setup.css";

export default function Setup() {
  const [namaWarung, setNamaWarung] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const { refreshProfile } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!namaWarung.trim()) {
      setError("Nama warung tidak boleh kosong");
      return;
    }

    setLoading(true);
    try {
      await api.post("/user/profile", { namaWarung });
      await refreshProfile();
      navigate("/dashboard");
    } catch (err) {
      setError("Gagal menyimpan, coba lagi");
    } finally {
      setLoading(false);
    }
  };

return (
  <div className="setup-page">
    <h2 className="setup-logo">NOTARAID</h2>
    <div className="setup-card">
      <h3>Nama warung kamu apa?</h3>
      <p className="setup-subtitle">
        Nama ini akan tampil di dashboard sebagai identitas warungmu.
      </p>

      <form onSubmit={handleSubmit}>
        <label>Nama Warung</label>
        <input
          type="text"
          value={namaWarung}
          onChange={(e) => setNamaWarung(e.target.value)}
        />

        {error && <p className="auth-error">{error}</p>}

        <button type="submit" className="auth-btn" disabled={loading}>
          {loading ? "Menyimpan..." : "Masuk Dashboard"}
        </button>
      </form>
    </div>
  </div>
)
}

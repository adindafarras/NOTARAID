// Guard route: redirect ke /login atau /setup sesuai status auth+profil. Terhubung ke: context/AuthContext.jsx
import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

// requireSetup: true = halaman butuh namaWarung sudah keisi (mis. Dashboard).
export default function ProtectedRoute({ children, requireSetup = true }) {
  const { currentUser, profile } = useAuth();

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (requireSetup && profile === false) {
    return <Navigate to="/setup" replace />;
  }

  if (!requireSetup && profile) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}

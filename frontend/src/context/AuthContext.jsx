// Context global auth+profil user. Terhubung ke: firebaseConfig.js, services/api.js, components/ProtectedRoute.jsx
import { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebaseConfig";
import api from "../services/api";
import { initLiveSync } from "../services/liveSync";

const AuthContext = createContext();

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [profile, setProfile] = useState(null); // null=belum dicek, {}=ada, false=404
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      // setCurrentUser dipanggil SETELAH profil selesai fetch, supaya keduanya update barengan
      // (mencegah nama warung "kelip" ke fallback sebelum nama asli muncul).
      if (user) {
        try {
          const res = await api.get("/user/profile");
          setProfile(res.data.data);
        } catch (err) {
          if (err.response?.status === 404) {
            setProfile(false);
          } else {
            console.error("Gagal cek profile:", err);
          }
        }
      } else {
        setProfile(null);
      }

      setCurrentUser(user);
      setLoading(false);
      initLiveSync(!!user);
    });

    return unsubscribe;
  }, []);

  // Dipanggil setelah Setup.jsx berhasil POST namaWarung agar context update tanpa reload.
  const refreshProfile = async () => {
    try {
      const res = await api.get("/user/profile");
      setProfile(res.data.data);
    } catch {
      setProfile(false);
    }
  };

  const value = { currentUser, profile, loading, refreshProfile };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
}

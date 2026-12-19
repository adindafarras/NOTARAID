// Context global auth+profil user. Terhubung ke: firebaseConfig.js, services/api.js, components/ProtectedRoute.jsx
import { AuthContext } from "./AuthContext";
import { Fragment, useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebaseConfig";
import api from "../services/api";
import { initLiveSync } from "../services/liveSync";



export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [profile, setProfile] = useState(null); // null=belum dicek, {}=ada, false=404
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let generation = 0;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      const current = ++generation;
      initLiveSync(false);
      setLoading(true);
      setProfile(null);
      // setCurrentUser dipanggil SETELAH profil selesai fetch, supaya keduanya update barengan
      // (mencegah nama warung "kelip" ke fallback sebelum nama asli muncul).
      if (user) {
        try {
          const res = await api.get("/user/profile");
          if (current !== generation) return;
          setProfile(res.data.data);
        } catch (err) {
          if (current !== generation) return;
          if (err.response?.status === 404) {
            setProfile(false);
          } else {
            console.error("Gagal cek profil", err.response?.status);
          }
        }
      } else {
        setProfile(null);
      }

      setCurrentUser(user);
      setLoading(false);
      initLiveSync(!!user);
    });

    return () => { generation++; unsubscribe(); initLiveSync(false); };
  }, []);

  // Dipanggil setelah Setup.jsx berhasil POST namaWarung agar context update tanpa reload.
  const refreshProfile = async () => {
    const owner = auth.currentUser;
    try {
      const res = await api.get("/user/profile");
      if (auth.currentUser !== owner) return;
      setProfile(res.data.data);
    } catch {
      if (owner === auth.currentUser) setProfile(false);
    }
  };

  const value = { currentUser, profile, loading, refreshProfile };

  return (
    <AuthContext.Provider value={value}>
      {!loading && <Fragment key={currentUser?.uid || "guest"}>{children}</Fragment>}
    </AuthContext.Provider>
  );
}

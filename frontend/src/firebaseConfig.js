// Konfigurasi & inisialisasi Firebase client SDK. Terhubung ke: context/AuthContext.jsx, services/api.js
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyAWXPRdlSFpjwNVh4gOKmDfD7isqnbg_cU",
  authDomain: "stream-anime-2d948.firebaseapp.com",
  projectId: "stream-anime-2d948",
  storageBucket: "stream-anime-2d948.firebasestorage.app",
  messagingSenderId: "1079332991601",
  appId: "1:1079332991601:web:9ad5406f80b60129e921d0"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export default app;

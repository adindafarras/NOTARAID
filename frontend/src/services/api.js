// Instance axios pusat + interceptor auth. Terhubung ke: firebaseConfig.js, dipakai semua services/*.js
import axios from "axios";
import { auth } from "../firebaseConfig";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:5000/api",
});

// Tempel token Firebase ke tiap request (auto-refresh hanya kalau mepet expired).
api.interceptors.request.use(async (config) => {
  const user = auth.currentUser;
  if (config.ownerUid && config.ownerUid !== user?.uid) throw new axios.Cancel("Akun berganti");
  if (user) {
    const token = await user.getIdToken();
    if (auth.currentUser !== user || (config.ownerUid && config.ownerUid !== user.uid)) {
      throw new axios.Cancel("Akun berganti");
    }
    config.ownerUid = user.uid;
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Jaring pengaman kalau backend balikin 401: force-refresh token lalu retry sekali, atau logout.
api.interceptors.response.use(
  (response) => {
    if (response.config.ownerUid && response.config.ownerUid !== auth.currentUser?.uid) {
      throw new axios.Cancel("Akun berganti");
    }
    return response;
  },
  async (error) => {
    const originalRequest = error.config;

    if (
      error.response?.status === 401 &&
      originalRequest?.ownerUid === auth.currentUser?.uid &&
      originalRequest && !originalRequest._retry &&
      auth.currentUser
    ) {
      originalRequest._retry = true;
      try {
        const freshToken = await auth.currentUser.getIdToken(true);
        originalRequest.headers.Authorization = `Bearer ${freshToken}`;
        return api(originalRequest);
      } catch (refreshError) {
        if (originalRequest.ownerUid !== auth.currentUser?.uid) return Promise.reject(error);
        auth.signOut();
        window.location.href = "/login";
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);

export default api;

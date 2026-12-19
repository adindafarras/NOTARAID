// Root routing app. Terhubung ke: context/AuthContext.jsx, context/MonthContext.jsx, layouts/DashboardLayout.jsx, semua pages/*
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext.jsx";
import { MonthProvider } from "./context/MonthContext.jsx";
import ProtectedRoute from "./components/ProtectedRoute";
import DashboardLayout from "./layouts/DashboardLayout";

import LandingPage from "./pages/LandingPage/LandingPage";
import Login from "./pages/Auth/Login";
import Register from "./pages/Auth/Register";
import Setup from "./pages/Setup/Setup";
import ForgotPassword from "./pages/Auth/ForgotPassword";

import Dashboard from "./pages/Dashboard/Dashboard";
import ScanNota from "./pages/ScanNota/ScanNota";
import DaftarProduk from "./pages/DaftarProduk/DaftarProduk";
import CekHargaStok from "./pages/CekHargaStok/CekHargaStok";
import BarangKadaluarsa from "./pages/BarangKadaluarsa/BarangKadaluarsa";
import AuditHistory from "./pages/RiwayatAudit/RiwayatAudit";
import Profil from "./pages/Profil/Profil";

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <MonthProvider>
          <Routes>
            {/* Public routes */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />

            {/* Setup: butuh login tapi belum wajib punya profil warung */}
            <Route
              path="/setup"
              element={
                <ProtectedRoute requireSetup={false}>
                  <Setup />
                </ProtectedRoute>
              }
            />

            {/* Semua halaman dashboard: nested route di dalam DashboardLayout */}
            <Route
              element={
                <ProtectedRoute requireSetup={true}>
                  <DashboardLayout />
                </ProtectedRoute>
              }
            >
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/scan-nota" element={<ScanNota />} />
              {/* Edit nota dari Audit History/Dashboard: komponen sama, load data lewat :id, skip upload/OCR */}
              <Route path="/scan-nota/edit/:id" element={<ScanNota />} />
              <Route path="/daftar-produk" element={<DaftarProduk />} />
              <Route path="/cek-harga-stok" element={<CekHargaStok />} />
              <Route path="/barang-kadaluarsa" element={<BarangKadaluarsa />} />
              <Route path="/audit-history" element={<AuditHistory />} />
              <Route path="/profil" element={<Profil />} />
            </Route>
          </Routes>
        </MonthProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;

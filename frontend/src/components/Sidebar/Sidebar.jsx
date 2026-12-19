// Sidebar navigasi utama. Terhubung ke: context/AuthContext.js, useAutoShrinkText.js, components/Modal/ConfirmModal.jsx
import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { signOut } from "firebase/auth";
import { auth } from "../../firebaseConfig";
import { useAuth } from "../../context/AuthContext";
import ConfirmModal from "../Modal/ConfirmModal";
import { useAutoShrinkText } from "./useAutoShrinkText";
import useIsMobile from "../../utils/useIsMobile";
import useBodyScrollLock from "../../utils/useBodyScrollLock";

import AuditIcon from "../../assets/Audit.svg";
import DashboardIcon from "../../assets/Dashboard.svg";
import ProductIcon from "../../assets/Product.svg";
import SearchIcon from "../../assets/search.svg";
import ProfileIcon from "../../assets/Profile.svg";
import ScanIcon from "../../assets/Scan.svg";
import KadaluarsaIcon from "../../assets/kadaluarsa.svg";
import BukaIcon from "../../assets/Buka.svg";
import TutupIcon from "../../assets/Tutup.svg";
import KeluarIcon from "../../assets/keluar.svg";

import "./Sidebar.css";

function StoreLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 9l1.5-5h15L21 9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 9v10a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 20v-6h6v6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 9a3 3 0 0 0 6 0M9 9a3 3 0 0 0 6 0M15 9a3 3 0 0 0 6 0" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const menuItems = [
  { to: "/dashboard", label: "Dashboard", icon: DashboardIcon },
  { to: "/scan-nota", label: "Scan Nota", icon: ScanIcon },
  { to: "/daftar-produk", label: "Daftar Produk", icon: ProductIcon },
  { to: "/cek-harga-stok", label: "Cek Harga Stok", icon: SearchIcon },
  { to: "/barang-kadaluarsa", label: "Barang Kadaluarsa", icon: KadaluarsaIcon, iconClassName: "sidebar-icon--dark" },
  { to: "/audit-history", label: "Riwayat Audit", icon: AuditIcon },
  { to: "/profil", label: "Profil", icon: ProfileIcon },
];

export default function Sidebar({ isOpen, onToggle }) {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const warungName = profile?.namaWarung || "Kios Nadya";
  const { textRef: brandRef, fontSize: brandFontSize } = useAutoShrinkText(warungName);
  const isMobile = useIsMobile(768);
  useBodyScrollLock(isOpen && isMobile);

  const handleLogout = async () => {
    setShowLogoutConfirm(false);
    // Navigate ke landing DULU baru signOut, supaya ProtectedRoute tidak keburu redirect ke /login.
    navigate("/", { replace: true });
    await signOut(auth);
  };

  return (
    <>
      {isOpen && <div className="sidebar-overlay" onClick={onToggle} />}

      <aside className={`sidebar ${isOpen ? "sidebar--open" : "sidebar--closed"}`}>
        <div className="sidebar-header">
          <div className="sidebar-brand-row">
            <span className="sidebar-logo"><StoreLogo /></span>
            <h2
              ref={brandRef}
              className="sidebar-brand"
              style={{ fontSize: `${brandFontSize}px` }}
              title={warungName}
            >
              {warungName}
            </h2>
          </div>
          <button className="sidebar-toggle-inline" onClick={onToggle} aria-label="Sembunyikan menu">
            <img src={TutupIcon} alt="Tutup" />
          </button>
        </div>

        <nav className="sidebar-nav">
          {menuItems.map(({ to, label, icon, iconClassName }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => `sidebar-link ${isActive ? "sidebar-link--active" : ""}`}
            >
              <img src={icon} className={`sidebar-icon ${iconClassName || ""}`.trim()} alt={label} />
              <span className="sidebar-label">{label}</span>
            </NavLink>
          ))}
        </nav>

        <button type="button" className="sidebar-logout" onClick={() => setShowLogoutConfirm(true)}>
          <img src={KeluarIcon} className="sidebar-icon" alt="" />
          <span className="sidebar-label">Keluar</span>
        </button>
      </aside>

      {!isOpen && (
        <button className="sidebar-toggle-floating" onClick={onToggle} aria-label="Tampilkan menu">
          <img src={BukaIcon} alt="Buka" />
        </button>
      )}

      <ConfirmModal
        isOpen={showLogoutConfirm}
        title="Keluar dari Akun?"
        message="Apakah Anda yakin ingin keluar?"
        confirmLabel="Ya, Keluar"
        onCancel={() => setShowLogoutConfirm(false)}
        onConfirm={handleLogout}
      />
    </>
  );
}

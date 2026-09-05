// Layout utama halaman dashboard (Sidebar + Outlet). Terhubung ke: components/Sidebar/Sidebar.jsx
import { useState, useEffect } from "react";
import { Outlet } from "react-router-dom";
import Sidebar from "../components/Sidebar/Sidebar";
import "./DashboardLayout.css";

export default function DashboardLayout() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(window.innerWidth > 768);

  // Auto-tutup sidebar saat resize turun ke breakpoint mobile.
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  return (
    <div className="dashboard-layout">
      <Sidebar isOpen={isSidebarOpen} onToggle={() => setIsSidebarOpen((v) => !v)} />
      <main className={`dashboard-content ${isSidebarOpen ? "dashboard-content--pushed" : ""}`}>
        <Outlet />
      </main>
    </div>
  );
}

// Tabel "Riwayat Nota Transaksi" shared oleh Dashboard (5 nota terbaru) & Riwayat Audit (sebulan penuh).
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import './ReceiptHistoryTable.css';

function useIsMobile(breakpoint = 768) {
  const [isMobile, setIsMobile] = useState(window.innerWidth <= breakpoint);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= breakpoint);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [breakpoint]);
  return isMobile;
}

function formatRupiah(value) {
  return `Rp. ${Math.round(Number(value || 0)).toLocaleString('id-ID')}`;
}

// Menampilkan nota status Draft maupun Terverifikasi (badge membedakan). showEdit=false di Dashboard
// (card ringkas 5-nota-terbaru hanya untuk "Lihat" sekilas; edit tetap lewat Riwayat Audit).
// headerAction: elemen opsional di sisi kanan judul (dipakai Riwayat Audit untuk filter status).
export default function ReceiptHistoryTable({
  receipts,
  title = 'Riwayat Nota Transaksi',
  emptyMessage = 'Belum ada nota.',
  onLihat,
  showEdit = true,
  headerAction = null,
}) {
  const isMobile = useIsMobile(768);
  const navigate = useNavigate();
  const handleEdit = (id) => navigate(`/scan-nota/edit/${id}`);

  return (
    <>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
          margin: '0 0 16px',
        }}
      >
        <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>{title}</h2>
        {headerAction}
      </div>

      {!isMobile && (
        <div className="rht-table-wrapper">
          <table className="rht-table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Nama Supplier</th>
                <th>Total Belanja Nota</th>
                <th>Total Potensi Laba</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {receipts.length === 0 && (
                <tr>
                  <td colSpan={6} className="rht-empty">{emptyMessage}</td>
                </tr>
              )}
              {receipts.map((r) => {
                const isVerified = r.status === 'Terverifikasi';
                return (
                  <tr key={r.id} className="rht-row">
                    <td>{r.date}</td>
                    <td>{r.supplierName || '-'}</td>
                    <td>{formatRupiah(r.totalBelanja)}</td>
                    <td>{formatRupiah(r.totalPotensiLaba)}</td>
                    <td>
                      <span className={`rht-status-badge ${isVerified ? 'rht-status-badge--verified' : 'rht-status-badge--draft'}`}>
                        {isVerified ? 'Terverifikasi' : 'Belum Diverifikasi'}
                      </span>
                    </td>
                    <td>
                      <span className="rht-aksi-cell">
                        <button className="btn-animated rht-lihat-btn" onClick={() => onLihat(r)}>
                          Lihat
                        </button>
                        {showEdit && (
                          <button className="btn-animated rht-edit-btn" onClick={() => handleEdit(r.id)}>
                            Edit
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {receipts.length === 0 && isMobile && <div className="rht-empty">{emptyMessage}</div>}

      {receipts.length > 0 && isMobile && (
        <div className="rht-card-list">
          {receipts.map((r) => {
            const isVerified = r.status === 'Terverifikasi';
            return (
              <div key={r.id} className="rht-transaction-card">
                <div className="rht-transaction-card-header">
                  <strong>{r.supplierName || '-'}</strong>
                  <span className={`rht-status-badge ${isVerified ? 'rht-status-badge--verified' : 'rht-status-badge--draft'}`}>
                    {isVerified ? 'Terverifikasi' : 'Belum Diverifikasi'}
                  </span>
                </div>
                <div className="rht-transaction-card-row">
                  <span>Tanggal</span>
                  <span>{r.date}</span>
                </div>
                <div className="rht-transaction-card-row">
                  <span>Total Belanja</span>
                  <span>{formatRupiah(r.totalBelanja)}</span>
                </div>
                <div className="rht-transaction-card-row">
                  <span>Total Potensi Laba</span>
                  <span>{formatRupiah(r.totalPotensiLaba)}</span>
                </div>
                <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                  <button
                    className="btn-animated rht-lihat-btn"
                    style={{ flex: 1 }}
                    onClick={() => onLihat(r)}
                  >
                    Lihat
                  </button>
                  {showEdit && (
                    <button
                      className="btn-animated rht-edit-btn"
                      style={{ flex: 1 }}
                      onClick={() => handleEdit(r.id)}
                    >
                      Edit
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

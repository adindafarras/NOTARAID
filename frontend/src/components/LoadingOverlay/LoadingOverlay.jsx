// Overlay loading full-screen selama proses OCR/upload/simpan, memblok interaksi halaman. Terhubung ke: components/Card.jsx
import Card from '../Card';
import './LoadingOverlay.css';

export default function LoadingOverlay({ message = 'Memproses...' }) {
  return (
    <div className="loading-overlay">
      <Card style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px', padding: '32px' }}>
        <div className="loading-spinner" />
        <span style={{ fontSize: '15px', fontWeight: 600, color: '#4D4D4D' }}>{message}</span>
      </Card>
    </div>
  );
}

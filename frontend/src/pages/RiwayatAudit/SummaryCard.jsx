// Kartu ringkasan generik dipakai berulang untuk 8 metrik Riwayat Audit. Terhubung ke: components/Card.jsx, components/InfoTooltip/InfoTooltip.jsx
import pensilIcon from '../../assets/pensil.svg';
import Card from '../../components/Card';
import InfoTooltip from '../../components/InfoTooltip/InfoTooltip';

export default function SummaryCard({ label, value, editable = false, onClick, infoTooltip }) {
  return (
    <Card
      className="ra-card"
      onClick={editable ? onClick : undefined}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        cursor: editable ? 'pointer' : 'default',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
        <span style={{ fontSize: '13px', color: '#8a8a8a', fontWeight: 600 }}>{label}</span>
        {editable && <img src={pensilIcon} alt="" style={{ width: '13px', height: '13px', flexShrink: 0, marginTop: '2px' }} />}
        {!editable && infoTooltip && <InfoTooltip message={infoTooltip} align="left" style={{ marginTop: '2px' }} />}
      </div>
      <span style={{ fontSize: '22px', fontWeight: 700, color: '#000000' }}>{value}</span>
      {editable && (
        <span style={{ fontSize: '11px', color: '#999999' }}>Klik untuk masukkan angka manual</span>
      )}
    </Card>
  );
}

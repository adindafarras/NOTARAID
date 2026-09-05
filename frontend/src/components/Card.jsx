// Wrapper visual standar (putih, border pink, radius 20px, shadow lembut) dipakai di seluruh dashboard.
// PENTING: tidak ada margin:auto di sini — itu bikin Card shrink-to-fit di parent flex/grid.
// Halaman yang butuh Card terpusat (mis. Profil) atur margin:auto sendiri lewat CSS class-nya.
export default function Card({ children, style = {}, className = '', ...rest }) {
  return (
    <div
      className={className}
      style={{
        background: '#FFFFFF',
        border: '2px solid #F7D6DD',
        borderRadius: '20px',
        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.1)',
        padding: '24px',
        boxSizing: 'border-box',
        ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  );
}

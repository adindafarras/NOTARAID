// Tombol generik reusable (dipakai berbagai halaman via className kustom).
const Button = ({ children, onClick, type = 'button', className = '' }) => {
  return (
    <button type={type} onClick={onClick} className={className}>
      {children}
    </button>
  );
};

export default Button;

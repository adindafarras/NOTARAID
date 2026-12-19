// Kolom pencarian produk untuk katalog dan cek harga.
import searchIcon from '../../assets/search.svg';
import './ProductSearchField.css';

export default function ProductSearchField({ label, placeholder, value, onChange, children, ...inputProps }) {
  return (
    <div className="product-search-field">
      <img src={searchIcon} alt="" className="product-search-field-icon" />
      <input
        {...inputProps}
        type="text"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
      />
      {children}
    </div>
  );
}

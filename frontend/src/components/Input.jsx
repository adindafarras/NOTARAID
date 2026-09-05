// Input teks generik dengan label (dipakai berbagai form sederhana).
const Input = ({ label, value, onChange, type = 'text', placeholder = '' }) => {
  return (
    <label>
      {label}
      <input
        type={type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
      />
    </label>
  );
};

export default Input;

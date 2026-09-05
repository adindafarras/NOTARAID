// Halaman Profil (Nama Warung/Email/Kata Sandi, satu mode edit untuk ketiganya). Terhubung ke: context/AuthContext.jsx, services/api.js
import { useState } from 'react';
import { updateEmail, updatePassword } from 'firebase/auth';
import Toast from '../../components/Toast/Toast';
import { useAuth } from '../../context/AuthContext';
import api from '../../services/api';
import ProfileIcon from '../../assets/Profile.svg';
import pensilIcon from '../../assets/pensil.svg';
import './Profil.css';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function StoreIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 9l1.5-5h15L21 9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 9v10a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 20v-6h6v6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 9a3 3 0 0 0 6 0M9 9a3 3 0 0 0 6 0M15 9a3 3 0 0 0 6 0" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="4" y="10" width="16" height="10" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
      <polyline points="20 6 9 17 4 12" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

// Input sandi mode edit: placeholder menandakan boleh dikosongkan (= sandi lama dipertahankan), toggle show/hide
// mengikuti pola PasswordInput di Login/Register, tanpa label ganda karena label barisnya sudah ada di luar.
function PasswordEditInput({ value, onChange }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="profil-password-input-wrapper">
      <input
        type={visible ? 'text' : 'password'}
        className="profil-field-input"
        placeholder="Kosongkan jika tidak ingin mengganti sandi"
        value={value}
        onChange={onChange}
      />
      <button
        type="button"
        className="profil-password-toggle"
        onClick={() => setVisible((v) => !v)}
        tabIndex={-1}
        aria-label={visible ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
      >
        {visible ? <EyeIcon /> : <EyeOffIcon />}
      </button>
    </div>
  );
}

export default function Profil() {
  const { profile, currentUser, refreshProfile } = useAuth();
  const [isEditing, setIsEditing] = useState(false);
  const [namaWarung, setNamaWarung] = useState(profile?.namaWarung || '');
  const [email, setEmail] = useState(currentUser?.email || '');
  const [newPassword, setNewPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (type, message) => setToast({ type, message });

  const handleStartEdit = () => {
    setNamaWarung(profile?.namaWarung || '');
    setEmail(currentUser?.email || '');
    setNewPassword('');
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setNewPassword('');
    setIsEditing(false);
  };

  const handleSave = async () => {
    const namaTrimmed = namaWarung.trim();
    const emailTrimmed = email.trim();
    const passwordTrimmed = newPassword.trim();

    if (namaTrimmed === '') {
      showToast('error', 'Nama warung tidak boleh kosong.');
      return;
    }
    if (!EMAIL_REGEX.test(emailTrimmed)) {
      showToast('error', 'Format email tidak valid.');
      return;
    }
    if (passwordTrimmed !== '' && passwordTrimmed.length < 6) {
      showToast('error', 'Sandi baru minimal 6 karakter.');
      return;
    }

    setIsSaving(true);
    try {
      // Email adalah kredensial sesi Firebase — kalau berubah, reload halaman penuh supaya token sinkron ulang.
      let needsReload = false;

      if (namaTrimmed !== profile?.namaWarung) {
        await api.post('/user/profile', { namaWarung: namaTrimmed });
      }

      if (emailTrimmed !== currentUser?.email) {
        await updateEmail(currentUser, emailTrimmed);
        needsReload = true;
      }

      // Kolom sandi dikosongkan -> sandi lama dipertahankan, tidak ada panggilan updatePassword sama sekali.
      if (passwordTrimmed !== '') {
        await updatePassword(currentUser, passwordTrimmed);
      }

      if (needsReload) {
        showToast('success', 'Profil berhasil diperbarui. Memuat ulang halaman...');
        setTimeout(() => window.location.reload(), 900);
        return;
      }

      await refreshProfile();
      setNewPassword('');
      setIsEditing(false);
      showToast('success', 'Profil berhasil diperbarui.');
    } catch (err) {
      if (err.code === 'auth/requires-recent-login') {
        showToast('error', 'Untuk keamanan, silakan keluar lalu masuk lagi sebelum mengganti email/sandi.');
      } else if (err.code === 'auth/email-already-in-use') {
        showToast('error', 'Email tersebut sudah dipakai akun lain.');
      } else if (err.code === 'auth/invalid-email') {
        showToast('error', 'Format email tidak valid.');
      } else if (err.code === 'auth/weak-password') {
        showToast('error', 'Sandi baru terlalu lemah, minimal 6 karakter.');
      } else {
        showToast('error', 'Gagal menyimpan perubahan. Silakan coba lagi.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="profil-page">
      <div className="profil-header">
        <div className="profil-avatar">
          <img src={ProfileIcon} alt="" />
        </div>
        <div>
          <div className="profil-name-row">
            <h1 className="profil-name">{profile?.namaWarung || 'Kios Nadya'}</h1>
            <span className="profil-owner-badge">Pemilik</span>
          </div>
          <p className="profil-email-sub">{currentUser?.email || '-'}</p>
        </div>
      </div>

      <div className="profil-section-header">
        <h2 className="profil-section-title">Informasi Akun</h2>
        <button
          type="button"
          className="btn-animated profil-edit-trigger"
          onClick={isEditing ? handleSave : handleStartEdit}
          disabled={isSaving}
        >
          {!isEditing && <img src={pensilIcon} alt="" />}
          {isEditing ? (isSaving ? 'Menyimpan...' : 'Simpan Perubahan') : 'Edit'}
        </button>
      </div>

      <div className="profil-field-list">
        <div className="profil-field-card">
          <span className="profil-field-icon-box"><StoreIcon /></span>
          <div className="profil-field-content">
            <span className="profil-field-label">Nama Warung</span>
            {isEditing ? (
              <input
                type="text"
                className="profil-field-input"
                value={namaWarung}
                onChange={(e) => setNamaWarung(e.target.value)}
                autoFocus
              />
            ) : (
              <span className="profil-field-value">{profile?.namaWarung || '-'}</span>
            )}
          </div>
        </div>

        <div className="profil-field-card">
          <span className="profil-field-icon-box"><MailIcon /></span>
          <div className="profil-field-content">
            <span className="profil-field-label">Email</span>
            {isEditing ? (
              <input
                type="email"
                className="profil-field-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            ) : (
              <span className="profil-field-value">{currentUser?.email || '-'}</span>
            )}
          </div>
          {!isEditing && currentUser?.emailVerified && (
            <span className="profil-verified-badge">
              <CheckIcon />
              Terverifikasi
            </span>
          )}
        </div>

        <div className="profil-field-card">
          <span className="profil-field-icon-box"><LockIcon /></span>
          <div className="profil-field-content">
            <span className="profil-field-label">Kata Sandi</span>
            {isEditing ? (
              <PasswordEditInput value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            ) : (
              <span className="profil-field-value">••••••••</span>
            )}
          </div>
        </div>
      </div>

      {isEditing && (
        <div className="profil-actions">
          <button className="btn-animated btn-secondary" onClick={handleCancelEdit} disabled={isSaving}>
            Batal
          </button>
        </div>
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

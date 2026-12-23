import React, { useState } from 'react';
import RecoveryLayout from '../components/RecoveryLayout.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { authApi } from '../utils/api.js';

export default function ForgotPassword({ initialEmail = '', onLinkSent, onBack }) {
  const { t, lang, translateAuthMessage } = useI18n();
  const [email, setEmail] = useState(initialEmail);
  const [errorState, setErrorState] = useState(null);
  const [loading, setLoading] = useState(false);

  const error = errorState
    ? errorState.key
      ? t(errorState.key, errorState.params)
      : translateAuthMessage(errorState.raw)
    : '';

  async function handleSendResetLink(event) {
    event.preventDefault();
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setErrorState({ key: 'auth.invalidEmail' });
      return;
    }

    setLoading(true);
    setErrorState(null);

    try {
      const res = await authApi.sendManagerResetLink(trimmed);
      if (res.success) {
        onLinkSent?.({
          email: trimmed,
          expiresAt: res.expiresAt,
          devResetUrl: res.devResetUrl,
        });
      } else {
        setErrorState(res.message ? { raw: res.message } : { key: 'auth.serverError' });
      }
    } catch (err) {
      setErrorState(err.message ? { raw: err.message } : { key: 'auth.serverError' });
    } finally {
      setLoading(false);
    }
  }

  return (
    <RecoveryLayout
      eyebrow={t('auth.forgotEyebrow')}
      title={t('auth.forgotTitle')}
      description={lang === 'en'
        ? 'Enter your manager email address and we will send a password reset link.'
        : 'Masukkan alamat email akun Manajer Anda untuk menerima tautan atur ulang kata sandi.'}
    >
      <form className="recovery-form forgot-form" noValidate onSubmit={handleSendResetLink}>
        {error && (
          <div className="recovery-error" role="alert" style={{ marginBottom: '1rem' }}>
            <p>{error}</p>
          </div>
        )}

        <div className="form-field">
          <label htmlFor="recovery-email">{t('auth.emailLabel')}</label>
          <input
            id="recovery-email"
            type="email"
            required
            autoComplete="email"
            autoCapitalize="none"
            placeholder={t('auth.emailPlaceholder')}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setErrorState(null);
            }}
            disabled={loading}
            aria-invalid={Boolean(error)}
          />
        </div>

        <button className="continue-button" type="submit" disabled={loading}>
          {loading
            ? (lang === 'en' ? 'Sending reset link...' : 'Mengirim tautan...')
            : (lang === 'en' ? 'Send Reset Link' : 'Kirim Tautan Reset')}
        </button>

        <aside className="recovery-info">
          <h3>{lang === 'en' ? 'Secure Reset Link' : 'Tautan Reset Aman'}</h3>
          <p>
            {lang === 'en'
              ? 'The reset link sent to your email is valid for 15 minutes and can only be used once.'
              : 'Tautan atur ulang yang dikirim ke email Anda berlaku selama 15 menit dan hanya dapat digunakan satu kali.'}
          </p>
        </aside>

        <button type="button" className="text-button recovery-back" onClick={() => onBack(email.trim())}>
          ← {t('auth.backToLoginBtn')}
        </button>
      </form>
    </RecoveryLayout>
  );
}

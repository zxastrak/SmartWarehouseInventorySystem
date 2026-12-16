import React, { useState, useEffect } from 'react';
import RecoveryLayout from '../components/RecoveryLayout.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import { authApi } from '../utils/api.js';

export default function ForgotPassword({ initialEmail = '', onBack }) {
  const { t, lang, translateAuthMessage } = useI18n();
  // steps: 'email' | 'otp' | 'password' | 'success'
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorState, setErrorState] = useState(null);
  const [infoState, setInfoState] = useState(null);
  const [devOtp, setDevOtp] = useState(null);
  const [loading, setLoading] = useState(false);
  const [countdown, setCountdown] = useState(0);

  const resolveMsg = (state) => {
    if (!state) return '';
    if (state.key) return t(state.key, state.params);
    return translateAuthMessage(state.raw);
  };
  const error = resolveMsg(errorState);
  const info = resolveMsg(infoState);

  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(c => c - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [countdown]);

  // Langkah 1: Kirim OTP ke Email
  async function handleSendOtp(event) {
    if (event) event.preventDefault();
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setErrorState({ key: 'auth.invalidEmail' });
      return;
    }

    setLoading(true);
    setErrorState(null);
    setInfoState(null);

    try {
      const res = await authApi.sendOtp(trimmed);
      if (res.success) {
        setInfoState({ key: 'auth.otpSentTo', params: { email: trimmed } });
        if (res.devOtp) setDevOtp(res.devOtp);
        setCountdown(60);
        setStep('otp');
      } else {
        setErrorState(res.message ? { raw: res.message } : { key: 'auth.otpSendFailed' });
      }
    } catch (err) {
      setErrorState(err.message ? { raw: err.message } : { key: 'auth.serverError' });
    } finally {
      setLoading(false);
    }
  }

  // Langkah 2: Verifikasi OTP
  async function handleVerifyOtp(event) {
    event.preventDefault();
    const cleanOtp = otp.trim();
    if (cleanOtp.length !== 6 || !/^\d{6}$/.test(cleanOtp)) {
      setErrorState({ key: 'auth.otpIncomplete' });
      return;
    }

    setLoading(true);
    setErrorState(null);

    try {
      const res = await authApi.verifyOtp(email.trim(), cleanOtp);
      if (res.success && res.resetToken) {
        setResetToken(res.resetToken);
        setErrorState(null);
        setStep('password');
      } else {
        setErrorState(res.message ? { raw: res.message } : { key: 'auth.otpInvalid' });
      }
    } catch (err) {
      setErrorState(err.message ? { raw: err.message } : { key: 'auth.verifyProcessError' });
    } finally {
      setLoading(false);
    }
  }

  // Langkah 3: Simpan Password Baru
  async function handlePasswordSubmit(event) {
    event.preventDefault();
    if (!newPassword || newPassword.length < 8) {
      setErrorState({ key: 'auth.newPasswordMinError' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorState({ key: 'auth.passwordsMismatch' });
      return;
    }

    setLoading(true);
    setErrorState(null);

    try {
      const res = await authApi.resetPassword({
        email: email.trim(),
        new_password: newPassword,
        resetToken,
      });

      if (res.success) {
        setStep('success');
      } else {
        setErrorState(res.message ? { raw: res.message } : { key: 'auth.resetPasswordFailed' });
      }
    } catch (err) {
      setErrorState(err.message ? { raw: err.message } : { key: 'auth.serverError' });
    } finally {
      setLoading(false);
    }
  }

  // Sukses
  if (step === 'success') {
    return (
      <RecoveryLayout
        eyebrow={t('auth.resetSuccessEyebrow')}
        title={t('auth.resetSuccessTitle')}
        description={t('auth.resetSuccessDesc')}
      >
        <div className="recovery-form" style={{ textAlign: 'center', padding: '1rem 0' }}>
          <div style={{ fontSize: '3.5rem', marginBottom: '1rem' }}>🎉</div>
          <p style={{ color: 'var(--susuno-ink, #2d3725)', marginBottom: '1.5rem', fontSize: '0.95rem' }}>
            {t('auth.resetSuccessBodyPrefix')}<strong>{email}</strong>{t('auth.resetSuccessBodySuffix')}
          </p>
          <button type="button" className="continue-button" onClick={() => onBack(email)}>
            {t('auth.backToLoginBtn')}
          </button>
        </div>
      </RecoveryLayout>
    );
  }

  // Layar 3: Password Baru
  if (step === 'password') {
    return (
      <RecoveryLayout
        eyebrow={t('auth.resetStepEyebrow')}
        title={t('auth.resetCreateTitle')}
        description={t('auth.resetCreateDesc', { email })}
      >
        <form className="recovery-form" noValidate onSubmit={handlePasswordSubmit}>
          {error && (
            <div className="recovery-error" role="alert" style={{ marginBottom: '1rem' }}>
              <strong>{t('auth.resetFailedTitle')}</strong>
              <p>{error}</p>
            </div>
          )}

          <div className="form-field">
            <label htmlFor="staff-new-password">{t('auth.newPasswordMinLabel')}</label>
            <div className="password-input-wrap">
              <input
                id="staff-new-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                placeholder={t('auth.newPasswordPlaceholder')}
                value={newPassword}
                onChange={e => { setNewPassword(e.target.value); setErrorState(null); }}
                disabled={loading}
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
              >
                {showPassword ? '🙈' : '👁️'}
              </button>
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="staff-confirm-password">{t('auth.confirmNewPasswordLabel')}</label>
            <input
              id="staff-confirm-password"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={8}
              placeholder={t('auth.confirmNewPasswordPlaceholder')}
              value={confirmPassword}
              onChange={e => { setConfirmPassword(e.target.value); setErrorState(null); }}
              disabled={loading}
            />
          </div>

          <button type="submit" className="continue-button" disabled={loading}>
            {loading ? t('auth.savingPassword') : t('auth.saveNewPasswordBtn')}
          </button>

          <aside className="recovery-info" style={{ marginTop: '1rem' }}>
            <h3>{lang === 'en' ? 'Account Security' : 'Keamanan Akun'}</h3>
            <p>
              {lang === 'en'
                ? 'Every password change is automatically recorded in the Manager Audit Log for warehouse security.'
                : 'Setiap perubahan kata sandi otomatis tercatat di Audit Log dashboard Manager demi keamanan gudang.'}
            </p>
          </aside>
        </form>
      </RecoveryLayout>
    );
  }

  // Layar 2: Input OTP
  if (step === 'otp') {
    return (
      <RecoveryLayout
        eyebrow={lang === 'en' ? 'STEP 2 OF 3' : 'LANGKAH 2 DARI 3'}
        title={t('auth.otpVerifyTitle')}
        description={t('auth.otpVerifyDesc', { email })}
      >
        <form className="recovery-form" noValidate onSubmit={handleVerifyOtp}>
          {info && !error && (
            <div className="recovery-notice-banner" role="status">
              {info}
            </div>
          )}

          {devOtp && (
            <div className="recovery-dev-otp">
              🔑 <strong>{t('auth.yourOtpCode')}</strong> <span style={{ fontWeight: 'bold', fontSize: '1.15rem', letterSpacing: '3px', marginLeft: '6px' }}>{devOtp}</span>
            </div>
          )}

          {error && (
            <div className="recovery-error" role="alert" style={{ marginBottom: '1rem' }}>
              <p>{error}</p>
            </div>
          )}

          <div className="form-field">
            <label htmlFor="input-otp">{t('auth.otpLabel')}</label>
            <input
              id="input-otp"
              type="text"
              required
              maxLength={6}
              autoFocus
              placeholder="123456"
              style={{ fontSize: '1.4rem', letterSpacing: '4px', textAlign: 'center', fontWeight: 'bold' }}
              value={otp}
              onChange={e => { setOtp(e.target.value.replace(/\D/g, '')); setErrorState(null); }}
              disabled={loading}
            />
          </div>

          <button type="submit" className="continue-button" disabled={loading || otp.length !== 6}>
            {loading ? t('auth.otpVerifyingBtn') : t('auth.otpVerifyAction')}
          </button>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.25rem', fontSize: '0.85rem' }}>
            <button
              type="button"
              className="text-button"
              disabled={countdown > 0 || loading}
              onClick={handleSendOtp}
              style={{ color: countdown > 0 ? 'var(--susuno-muted, #999)' : 'var(--susuno-primary-ink, #449e8a)' }}
            >
              {countdown > 0 ? t('auth.otpResendCountdown', { seconds: countdown }) : t('auth.otpResendAction')}
            </button>
            <button type="button" className="text-button" onClick={() => { setStep('email'); setErrorState(null); }}>
              {t('auth.changeEmailStep')}
            </button>
          </div>
        </form>
      </RecoveryLayout>
    );
  }

  // Layar 1: Input Email
  return (
    <RecoveryLayout
      eyebrow={t('auth.forgotEyebrow')}
      title={t('auth.forgotTitle')}
      description={t('auth.forgotDescription')}
    >
      <form className="recovery-form forgot-form" noValidate onSubmit={handleSendOtp}>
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
            onChange={event => { setEmail(event.target.value); setErrorState(null); }}
            disabled={loading}
            aria-invalid={Boolean(error)}
          />
        </div>

        <button className="continue-button" type="submit" disabled={loading}>
          {loading ? t('auth.forgotSending') : t('auth.forgotSendBtn')}
        </button>

        <aside className="recovery-info">
          <h3>{lang === 'en' ? 'Secure Verification' : 'Verifikasi Aman'}</h3>
          <p>{t('auth.forgotNote', { minutes: 5 })}</p>
        </aside>

        <button type="button" className="text-button recovery-back" onClick={() => onBack(email.trim())}>
          ← {t('auth.backToLoginBtn')}
        </button>
      </form>
    </RecoveryLayout>
  );
}

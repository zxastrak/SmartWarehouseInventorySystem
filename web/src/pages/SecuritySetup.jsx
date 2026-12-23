import React, { useEffect, useRef, useState } from 'react';
import BrandPanel from '../components/BrandPanel.jsx';
import SignUpSteps from '../components/SignUpSteps.jsx';
import FormField from '../components/FormField.jsx';
import { authApi } from '../utils/api.js';
import { useI18n } from '../i18n/I18nContext.jsx';
import LanguageSwitcher from '../i18n/LanguageSwitcher.jsx';
import CardboardSilhouette from '../components/CardboardSilhouette.jsx';

function PasswordField({ name, label, error, ...inputProps }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="form-field">
      <label htmlFor={name}>{label} <span className="required-mark" aria-hidden="true">*</span></label>
      <div className="password-input-wrap">
        <input
          {...inputProps}
          id={name} name={name} type={visible ? 'text' : 'password'} required
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${name}-error` : undefined}
        />
        <button
          type="button" className="password-toggle"
          aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
          aria-controls={name}
          onClick={() => setVisible(current => !current)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
            {!visible && <path d="M3 3 21 21" />}
          </svg>
        </button>
      </div>
      {error && <p className="field-error" id={`${name}-error`}>{error}</p>}
    </div>
  );
}

const initialValues = {
  username: '',
  password: '',
  confirmPassword: '',
  acceptedTerms: false,
};

function validateSecurity(values, t) {
  const errors = {};
  if (!/^[A-Za-z0-9._-]{3,12}$/.test(values.username.trim())) {
    errors.username = t('auth.invalidUsername');
  }
  const pw = values.password;
  if (
    pw.length < 8 ||
    !/[A-Z]/.test(pw) ||
    !/[a-z]/.test(pw) ||
    !/[0-9]/.test(pw) ||
    !/[^A-Za-z0-9]/.test(pw)
  ) {
    errors.password = t('auth.invalidPasswordFormat');
  }
  if (!values.confirmPassword) {
    errors.confirmPassword = t('auth.confirmPasswordRequired');
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = t('auth.passwordsMismatch');
  }
  if (!values.acceptedTerms) {
    errors.acceptedTerms = t('auth.acceptTermsRequired');
  }
  return errors;
}

export default function SecuritySetup({ initialData, onBack, email, onChangeEmail, manager, warehouse, onSignIn }) {
  const { t } = useI18n();
  const [values, setValues] = useState(initialData ?? initialValues);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [complete, setComplete] = useState(false);

  function handleChange(event) {
    const { name, type, checked, value } = event.target;
    setValues(current => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
    setErrors(current => ({ ...current, [name]: undefined }));
    setNotice('');
  }

  function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validateSecurity(values, t);
    setErrors(nextErrors);
    setNotice('');
    const firstInvalid = Object.keys(nextErrors)[0];
    if (firstInvalid) {
      document.getElementById(firstInvalid)?.focus();
      return;
    }
    // Frontend validation only. Connect the registration API here later.
    // Never log passwords or store them in localStorage/sessionStorage.
    setVerifying(true);
  }

  if (complete) {
    return <WorkspaceReady manager={manager} warehouse={warehouse} onSignIn={onSignIn} />;
  }

  if (verifying) {
    return (
      <EmailVerification
        email={email}
        username={values.username.trim()}
        password={values.password}
        manager={manager}
        warehouse={warehouse}
        onChangeEmail={() => onChangeEmail?.(values)}
        onVerified={() => setComplete(true)}
      />
    );
  }

  return (
    <main className="signup-layout">
      <BrandPanel />
      <section className="form-panel security-panel" aria-labelledby="security-title" style={{ position: 'relative' }}>
        <LanguageSwitcher variant="auth-pill" />
        <CardboardSilhouette />
        <div className="signup-content" style={{ position: 'relative', zIndex: 1 }}>
          <header className="signup-header">
            <p className="form-eyebrow">{t('auth.signupEyebrow')}</p>
            <h2 id="security-title">{t('auth.securityTitle')}</h2>
            <p className="form-description">{t('auth.securitySubtitle')}</p>
          </header>
          <SignUpSteps activeStep={3} />
          <form className="manager-form security-form" noValidate onSubmit={handleSubmit}>
            <FormField
              name="username" label={t('auth.usernameLabel')} placeholder={t('auth.usernamePlaceholder')}
              autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={12}
              value={values.username} error={errors.username} onChange={handleChange}
            />
            <PasswordField
              name="password" label={t('auth.passwordLabel')} type="password"
              placeholder={t('auth.passwordPlaceholder')} autoComplete="new-password" minLength={8}
              value={values.password} error={errors.password} onChange={handleChange}
            />
            <PasswordField
              name="confirmPassword" label={t('auth.confirmPasswordLabel')} type="password"
              placeholder={t('auth.confirmPasswordPlaceholder')} autoComplete="new-password"
              value={values.confirmPassword} error={errors.confirmPassword} onChange={handleChange}
            />
            <aside className="manager-access" aria-labelledby="manager-access-title">
              <h3 id="manager-access-title">{t('auth.managerAccessTitle')}</h3>
              <p>{t('auth.managerAccessBody')}</p>
              <p className="access-note">{t('auth.managerAccessNote')}</p>
            </aside>
            <div className="terms-field">
              <label className="terms-label" htmlFor="acceptedTerms">
                <input
                  id="acceptedTerms" name="acceptedTerms" type="checkbox" required
                  checked={values.acceptedTerms} onChange={handleChange}
                  aria-invalid={Boolean(errors.acceptedTerms)}
                  aria-describedby={errors.acceptedTerms ? 'acceptedTerms-error' : undefined}
                />
                <span>{t('auth.acceptTerms')}</span>
              </label>
              {errors.acceptedTerms && <p id="acceptedTerms-error" className="field-error">{errors.acceptedTerms}</p>}
            </div>
            <div className="warehouse-actions security-actions">
              <button type="button" className="back-button" onClick={() => onBack?.(values)}>{t('auth.back')}</button>
              <button type="submit" className="continue-button">{t('auth.createManagerAccount')}</button>
            </div>
            {notice && <p className="form-notice warehouse-notice" role="status">{notice}</p>}
          </form>
        </div>
      </section>
    </main>
  );
}

function EmailVerification({ email, username, password, manager, warehouse, onChangeEmail, onVerified }) {
  const { t, lang, translateAuthMessage } = useI18n();
  const [digits, setDigits] = useState(Array(6).fill(''));
  const [expiresAt, setExpiresAt] = useState(() => Date.now() + 300000);
  const [remaining, setRemaining] = useState(300);
  const [errorState, setErrorState] = useState(null);
  const [noticeState, setNoticeState] = useState({ key: 'auth.sendingOtp' });
  const [loading, setLoading] = useState(false);
  const inputs = useRef([]);
  const sentForEmailRef = useRef('');

  const resolveMsg = (state) => {
    if (!state) return '';
    if (state.key) return t(state.key, state.params);
    return translateAuthMessage(state.raw);
  };
  const error = resolveMsg(errorState);
  const notice = resolveMsg(noticeState);

  useEffect(() => {
    inputs.current[0]?.focus();
    if (sentForEmailRef.current === email) return;
    sentForEmailRef.current = email;
    // Otomatis kirim kode OTP ke email saat layar verifikasi pendaftaran dibuka
    authApi.sendOtp(email, 'register')
      .then(res => {
        if (res.success) {
          setNoticeState({ key: 'auth.otpSentTo', params: { email } });
        } else {
          setErrorState(res.message ? { raw: res.message } : { key: 'auth.otpSendFailed' });
          setNoticeState(null);
        }
      })
      .catch(err => {
        setErrorState(err.message ? { raw: err.message } : { key: 'auth.serverError' });
        setNoticeState(null);
      });
  }, [email]);

  useEffect(() => {
    const tick = () => setRemaining(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  function updateDigits(index, text) {
    const numbers = text.replace(/\D/g, '').slice(0, 6 - index);
    setErrorState(null);
    setNoticeState(null);
    setDigits(current => {
      const next = [...current];
      if (!numbers) next[index] = '';
      else numbers.split('').forEach((number, offset) => { next[index + offset] = number; });
      return next;
    });
    if (numbers) inputs.current[Math.min(index + numbers.length, 5)]?.focus();
  }

  async function verify(event) {
    event.preventDefault();
    setNoticeState(null);
    if (Date.now() >= expiresAt) {
      setErrorState({ key: 'auth.otpExpired' });
      return;
    }
    const empty = digits.findIndex(digit => !digit);
    if (empty !== -1) {
      setErrorState({ key: 'auth.otpIncomplete' });
      inputs.current[empty]?.focus();
      return;
    }
    setErrorState(null);
    setLoading(true);

    try {
      const otpCode = digits.join('');
      // 1. Verifikasi kode OTP ke backend
      const verifyRes = await authApi.verifyOtp(email, otpCode);
      if (!verifyRes.success) {
        setErrorState(verifyRes.message ? { raw: verifyRes.message } : { key: 'auth.otpInvalid' });
        setLoading(false);
        return;
      }

      // 2. Daftarkan akun Manager ke database
      const regRes = await authApi.registerManager({
        name: manager?.fullName || 'Manager',
        username: username || '',
        email,
        phone: manager?.phone || '',
        jobTitle: manager?.jobTitle || 'Warehouse Manager',
        warehouse: warehouse?.warehouseName || warehouse?.name || '',
        warehouseCode: warehouse?.warehouseCode || warehouse?.code || '',
        organization: warehouse?.organization || '',
        city: warehouse?.city || '',
        password,
        resetToken: verifyRes.resetToken,
      });

      if (!regRes.success && regRes.status !== 409) {
        setErrorState(regRes.message ? { raw: regRes.message } : { key: 'auth.registerFailed' });
        setLoading(false);
        return;
      }

      onVerified?.();
    } catch (err) {
      setErrorState(err.message ? { raw: err.message } : { key: 'auth.verifyProcessError' });
    } finally {
      setLoading(false);
    }
  }

  async function resend() {
    setDigits(Array(6).fill(''));
    setExpiresAt(Date.now() + 300000);
    setErrorState(null);
    setNoticeState({ key: 'auth.otpResending' });
    setLoading(true);

    try {
      const res = await authApi.sendOtp(email, 'register');
      if (res.success) {
        setNoticeState({ key: 'auth.otpResentTo', params: { email } });
      } else {
        setErrorState(res.message ? { raw: res.message } : { key: 'auth.otpResendFailed' });
        setNoticeState(null);
      }
    } catch (err) {
      setErrorState(err.message ? { raw: err.message } : { key: 'auth.serverError' });
      setNoticeState(null);
    } finally {
      setLoading(false);
      inputs.current[0]?.focus();
    }
  }

  const countdown = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;

  return (
    <main className="signup-layout">
      <BrandPanel />
      <section className="form-panel verify-panel" aria-labelledby="verify-title" style={{ position: 'relative' }}>
        <LanguageSwitcher variant="auth-pill" />
        <CardboardSilhouette />
        <div className="signup-content" style={{ position: 'relative', zIndex: 1 }}>
          <header className="signup-header">
            <p className="form-eyebrow">{lang === 'en' ? 'MANAGER EMAIL VERIFICATION' : 'VERIFIKASI EMAIL MANAGER'}</p>
            <h2 id="verify-title">{t('auth.otpTitle')}</h2>
            <p className="form-description">{t('auth.otpDescription')} <strong>{email}</strong>.</p>
          </header>
          <SignUpSteps activeStep={3} />
          <form className="verify-form" noValidate onSubmit={verify}>
            <div className="otp-inputs" role="group" aria-label="Six-digit verification code" aria-describedby={error ? 'otp-error' : undefined}>
              {digits.map((digit, index) => (
                <input
                  key={index} ref={element => { inputs.current[index] = element; }}
                  type="text" inputMode="numeric" pattern="[0-9]*"
                  autoComplete={index === 0 ? 'one-time-code' : 'off'}
                  aria-label={`Digit ke-${index + 1}`} aria-invalid={Boolean(error)}
                  value={digit}
                  disabled={loading}
                  onChange={event => updateDigits(index, event.target.value)}
                  onFocus={event => event.target.select()}
                  onPaste={event => {
                    event.preventDefault();
                    updateDigits(index, event.clipboardData.getData('text'));
                  }}
                  onKeyDown={event => {
                    if (event.key === 'Backspace' && !digit && index > 0) {
                      event.preventDefault();
                      setDigits(current => current.map((value, position) => position === index - 1 ? '' : value));
                      inputs.current[index - 1]?.focus();
                    }
                    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                      event.preventDefault();
                      inputs.current[Math.max(0, Math.min(5, index + (event.key === 'ArrowLeft' ? -1 : 1)))]?.focus();
                    }
                  }}
                />
              ))}
            </div>
            {error && <p className="field-error" id="otp-error" role="alert">{error}</p>}
            {notice && !error && <p className="form-notice verification-notice" role="status">{notice}</p>}
            <p className="code-countdown">{remaining > 0 ? t('auth.otpExpiresIn', { time: countdown }) : t('auth.otpExpired')}</p>
            <button type="submit" className="continue-button verify-button" disabled={loading || digits.some(d => !d)}>
              {loading ? t('auth.otpVerifyingBtn') : t('auth.otpVerifyBtn')}
            </button>
            <p className="resend-prompt">{lang === 'en' ? "Didn't receive a code?" : 'Belum menerima kode?'} <button type="button" className="text-button" disabled={loading} onClick={resend}>{t('auth.otpResendBtn')}</button></p>
            <button type="button" className="text-button change-email" onClick={onChangeEmail}>← {t('auth.otpChangeEmail')}</button>
          </form>
        </div>
      </section>
    </main>
  );
}

function WorkspaceReady({ manager, warehouse, onSignIn }) {
  const { t } = useI18n();
  const [notice, setNotice] = useState('');
  const firstName = manager?.fullName?.trim().split(/\s+/)[0] || 'Manager';
  const warehouseName = warehouse?.warehouseName || 'your warehouse';
  const warehouseCode = warehouse?.warehouseCode || '';

  return (
    <main className="signup-layout">
      <BrandPanel />
      <section className="form-panel ready-panel" aria-labelledby="ready-title" style={{ position: 'relative' }}>
        <LanguageSwitcher variant="auth-pill" />
        <CardboardSilhouette />
        <div className="signup-content" style={{ position: 'relative', zIndex: 1 }}>
          <header className="signup-header">
            <p className="form-eyebrow">{t('auth.readyEyebrow')}</p>
            <h2 id="ready-title">{t('auth.readyTitlePrefix')}{firstName}!</h2>
            <p className="form-description">{t('auth.readySubtitlePrefix')}{warehouseName}{t('auth.readySubtitleSuffix')}</p>
          </header>
          <SignUpSteps activeStep={3} />
          <div className="ready-content">
            <div className="success-check" aria-hidden="true">
              <svg width="64" height="64" viewBox="0 0 64 64" fill="none">
                <path d="M8 33 25 50 57 12" stroke="currentColor" strokeWidth="7" />
              </svg>
            </div>
            <h3>{t('auth.readyAccountCreated')}</h3>
            <p className="ready-description">{t('auth.readyPrimaryManagerPrefix')}{warehouseName}{warehouseCode ? ` · ${warehouseCode}` : ''}.</p>
            <div className="ready-next-steps">
              <p>{t('auth.readyNextSteps')}</p>
              <ol>
                <li>{t('auth.readyStep1')}</li>
                <li>{t('auth.readyStep2')}</li>
                <li>{t('auth.readyStep3')}</li>
              </ol>
            </div>
            <button type="button" className="continue-button ready-button" onClick={() => {
              if (onSignIn) onSignIn();
              else setNotice('The Sign In page will be connected in the next frontend step.');
            }}>{t('auth.readyContinueSignIn')}</button>
            {notice && <p className="form-notice ready-notice" role="status">{notice}</p>}
          </div>
        </div>
      </section>
    </main>
  );
}
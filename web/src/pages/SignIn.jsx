import React, { useEffect, useRef, useState } from 'react';
import BrandPanel from '../components/BrandPanel.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import LanguageSwitcher from '../i18n/LanguageSwitcher.jsx';
import '../styles/recovery.css';

export default function SignIn({ onCreateAccount, initialEmail = '', onSignIn }) {
  const { t, translateAuthMessage } = useI18n();
  const [values, setValues] = useState({ email: initialEmail, password: '' });
  const [visible, setVisible] = useState(false);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [showAdminHelp, setShowAdminHelp] = useState(false);
  const helpTriggerRef = useRef(null);

  useEffect(() => {
    if (!showAdminHelp) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setShowAdminHelp(false);
        helpTriggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showAdminHelp]);

  function handleChange(event) {
    const { name, value } = event.target;
    setValues(current => ({ ...current, [name]: value }));
    setErrors(current => ({ ...current, [name]: undefined }));
    setAuthError('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = {};
    const trimmedEmail = values.email.trim();
    if (!/^[^\s@]+@[^\s@]+$/.test(trimmedEmail)) {
      nextErrors.email = t('auth.invalidEmail');
    }
    if (!values.password) {
      nextErrors.password = t('auth.emptyPassword');
    }
    setErrors(nextErrors);
    setAuthError('');

    const firstInvalid = Object.keys(nextErrors)[0];
    if (firstInvalid) {
      document.getElementById(`signin-${firstInvalid}`)?.focus();
      return;
    }

    setLoading(true);
    try {
      if (onSignIn) {
        const effectiveEmail = trimmedEmail.endsWith('@test') ? `${trimmedEmail}.com` : trimmedEmail;
        const result = await onSignIn({ email: effectiveEmail, password: values.password });
        if (result && result.success === false) {
          setAuthError(result.message || 'auth.invalidCredentials');
        }
      }
    } catch (err) {
      setAuthError(err.message || 'auth.serverError');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="signup-layout">
      <BrandPanel />
      <section className={`form-panel signin-panel${authError ? ' signin-failed' : ''}`} aria-labelledby="signin-title" style={{ position: 'relative' }}>
        <LanguageSwitcher variant="auth-pill" />
        <svg
          aria-hidden="true"
          viewBox="0 0 360 240"
          fill="none"
          style={{
            position: 'absolute',
            bottom: 0,
            right: 0,
            width: '680px',
            maxWidth: '75%',
            height: 'auto',
            pointerEvents: 'none',
            zIndex: 0,
            opacity: 0.45,
          }}
        >
          {/* Back-left tall box */}
          <rect x="130" y="34" width="92" height="82" rx="4" fill="#cbd5e1" />
          <rect x="168" y="34" width="16" height="22" fill="#e2e8f0" />
          {/* Back-right tall box */}
          <rect x="232" y="54" width="88" height="74" rx="4" fill="#d5dde7" />
          <rect x="268" y="54" width="16" height="20" fill="#e2e8f0" />
          {/* Mid-left box */}
          <rect x="78" y="102" width="106" height="86" rx="4" fill="#dce3ec" />
          <rect x="123" y="102" width="16" height="22" fill="#eef2f6" />
          {/* Mid-right wide box */}
          <rect x="192" y="114" width="144" height="126" rx="4" fill="#cbd5e1" />
          <rect x="256" y="114" width="18" height="26" fill="#e2e8f0" />
          {/* Front-left box */}
          <rect x="34" y="168" width="108" height="72" rx="4" fill="#e2e8f0" />
          <rect x="80" y="168" width="16" height="18" fill="#f1f5f9" />
          {/* Front-center small box */}
          <rect x="148" y="156" width="98" height="84" rx="4" fill="#d5dde7" />
          <rect x="189" y="156" width="16" height="20" fill="#eef2f6" />
          {/* Front-right small box */}
          <rect x="268" y="182" width="92" height="58" rx="4" fill="#dce3ec" />
          <rect x="306" y="182" width="16" height="16" fill="#f1f5f9" />
        </svg>
        <div className="signup-content" style={{ position: 'relative', zIndex: 1 }}>
          <header className="signup-header">
            <h2 id="signin-title">{t("auth.signIn")}</h2>
            <p className="form-description">{t("auth.signInSubtitle")}</p>
          </header>

          {authError && (
            <div className="recovery-error signin-error" role="alert" style={{ marginTop: '0.875rem', marginBottom: 0 }}>
              <strong>{t("auth.signInFailed")}</strong>
              <p>{authError.startsWith('auth.') ? t(authError) : translateAuthMessage(authError)}</p>
            </div>
          )}

          <form className="signin-form" noValidate onSubmit={handleSubmit}>
            <div className="form-field">
              <label htmlFor="signin-email">{t("auth.emailLabel")}</label>
              <input
                id="signin-email"
                name="email"
                type="email"
                required
                placeholder={t("auth.emailPlaceholder")}
                autoComplete="username"
                autoCapitalize="none"
                value={values.email}
                onChange={handleChange}
                disabled={loading}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'signin-email-error' : undefined}
              />
              {errors.email && <p className="field-error" id="signin-email-error">{errors.email}</p>}
            </div>

            <div className="form-field signin-password-field">
              <label htmlFor="signin-password">{t("auth.passwordLabel")}</label>
              <div className="password-input-wrap">
                <input
                  id="signin-password"
                  name="password"
                  type={visible ? 'text' : 'password'}
                  required
                  placeholder={t("auth.passwordPlaceholder")}
                  autoComplete="current-password"
                  value={values.password}
                  onChange={handleChange}
                  disabled={loading}
                  aria-invalid={Boolean(errors.password || authError)}
                  aria-describedby={errors.password ? 'signin-password-error' : undefined}
                />
                <button
                  type="button"
                  className="password-toggle"
                  aria-label={visible ? t('auth.hidePassword') : t('auth.showPassword')}
                  aria-controls="signin-password"
                  onClick={() => setVisible(current => !current)}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                    <circle cx="12" cy="12" r="3" />
                    {!visible && <path d="M3 3 21 21" />}
                  </svg>
                </button>
              </div>
              {errors.password && <p className="field-error" id="signin-password-error">{errors.password}</p>}
            </div>

            <div className="forgot-password-row">
              <button
                ref={helpTriggerRef}
                type="button"
                className="text-button"
                style={{ fontSize: '0.85rem', color: 'var(--susuno-muted, #596153)', minHeight: '44px', padding: '0 4px' }}
                onClick={() => setShowAdminHelp(true)}
              >
                {t("auth.forgotPassword")}
              </button>
            </div>

            <button type="submit" className="continue-button signin-button" disabled={loading}>
              {loading ? t("auth.signingIn") : t("auth.signIn")}
            </button>
          </form>

          {showAdminHelp && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="admin-help-title"
              style={{
                marginTop: '1rem',
                padding: '1rem',
                borderRadius: '8px',
                backgroundColor: '#f6f8f5',
                border: '1px solid #d3ded0',
                color: '#2d3725',
                fontSize: '0.9rem',
                lineHeight: '1.4',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <strong id="admin-help-title">
                  {t('auth.forgotHelpTitle')}
                </strong>
                <button
                  type="button"
                  onClick={() => {
                    setShowAdminHelp(false);
                    helpTriggerRef.current?.focus();
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '1rem',
                    color: '#2d3725',
                    minWidth: '44px',
                    minHeight: '44px',
                    display: 'grid',
                    placeItems: 'center',
                    borderRadius: '8px',
                  }}
                  aria-label={t('auth.closeHelp')}
                >
                  ✕
                </button>
              </div>
              <p style={{ margin: '0 0 0.5rem' }}>
                {t('auth.forgotHelpBodyPrefix')}<strong>{t('auth.forgotHelpBodyBold')}</strong>{t('auth.forgotHelpBodySuffix')}
              </p>
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#3b4335' }}>
                {t('auth.forgotHelpNotePrefix')}<strong>{t('auth.forgotHelpNoteBold')}</strong>{t('auth.forgotHelpNoteSuffix')}
              </p>
            </div>
          )}

          <div className="signin-register" style={{ marginTop: '1.5rem' }}>
            <p>{t("auth.noAccount")}</p>
            <button type="button" className="back-button create-account-button" onClick={onCreateAccount}>
              {t("auth.setupWorkspace")}
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}

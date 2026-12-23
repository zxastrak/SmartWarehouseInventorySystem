import React, { useEffect, useState } from 'react';
import RecoveryLayout from '../components/RecoveryLayout.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';

export default function ResetLinkSent({ email, expiresAt, devResetUrl = '', onResend, onOpenReset, onBack }) {
  const { t, lang } = useI18n();
  const [notice, setNotice] = useState('');
  const [resending, setResending] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const expired = expiresAt > 0 && now >= expiresAt;

  async function handleResend() {
    if (resending || !onResend) return;
    setResending(true);
    setNotice('');
    try {
      const ok = await onResend();
      if (ok !== false) {
        setNow(Date.now());
        setNotice(lang === 'en' ? 'A new reset link has been sent to your email.' : 'Tautan reset baru telah dikirim ke email Anda.');
      }
    } finally {
      setResending(false);
    }
  }

  return (
    <RecoveryLayout title={t('auth.resetLinkSentTitle')} description={t('auth.resetLinkSentDesc')}>
      <div className="recovery-result sent-result">
        <div className="recovery-icon" aria-hidden="true">
          <svg width="58" height="58" viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round">
            <rect x="6" y="13" width="52" height="38" rx="1" />
            <path d="m7 14 25 18 25-18" />
          </svg>
        </div>
        <h3>{t('auth.resetLinkSentHeading')}</h3>
        <p className="recovery-description">{t('auth.resetLinkSentTo', { email })}</p>
        <div className="recovery-link-info">
          <strong>{expired ? t('auth.resetLinkExpired') : t('auth.resetLinkExpires')}</strong>
          <p>{t('auth.resetLinkSpamHint')}</p>
        </div>
        <button type="button" className="text-button resend-email" disabled={resending} onClick={handleResend}>
          {resending ? (lang === 'en' ? 'Sending...' : 'Mengirim...') : t('auth.resendEmail')}
        </button>
        <button type="button" className="text-button recovery-back muted-back" onClick={() => onBack(email)}>
          ← {t('auth.backToSignIn')}
        </button>
        {devResetUrl && (
          <div className="recovery-demo">
            <p>{t('auth.demoPreviewNoEmail')}</p>
            <button type="button" className="text-button" disabled={expired} onClick={() => onOpenReset?.(devResetUrl)}>
              {t('auth.previewResetLink')}
            </button>
          </div>
        )}
        {notice && <p className="form-notice recovery-notice" role="status">{notice}</p>}
      </div>
    </RecoveryLayout>
  );
}

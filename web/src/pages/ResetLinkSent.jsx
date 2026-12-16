import React, { useEffect, useState } from 'react';
import RecoveryLayout from '../components/RecoveryLayout.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';

export default function ResetLinkSent({ email, expiresAt, onResend, onOpenReset, onBack }) {
  const { t } = useI18n();
  const [noticeKey, setNoticeKey] = useState('');
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const expired = now >= expiresAt;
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
        <a className="continue-button email-app-button" href="mailto:">{t('auth.openEmailApp')}</a>
        <button type="button" className="text-button resend-email" onClick={() => {
          onResend(); setNow(Date.now()); setNoticeKey('auth.demoLinkRenewed');
        }}>{t('auth.resendEmail')}</button>
        <button type="button" className="text-button recovery-back muted-back" onClick={() => onBack(email)}>← {t('auth.backToSignIn')}</button>
        <div className="recovery-demo">
          <p>{t('auth.demoPreviewNoEmail')}</p>
          <button type="button" className="text-button" disabled={expired} onClick={onOpenReset}>{t('auth.previewResetLink')}</button>
        </div>
        {noticeKey && <p className="form-notice recovery-notice" role="status">{t(noticeKey)}</p>}
      </div>
    </RecoveryLayout>
  );
}

import React from 'react';
import RecoveryLayout from '../components/RecoveryLayout.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';

export default function PasswordUpdated({ onSignIn }) {
  const { t } = useI18n();
  return (
    <RecoveryLayout title={t('auth.passwordUpdatedTitle')} description={t('auth.passwordUpdatedDesc')}>
      <div className="recovery-result updated-result">
        <div className="recovery-icon success-icon" aria-hidden="true">
          <svg width="62" height="62" viewBox="0 0 64 64" fill="none"><path d="M8 33 25 50 57 12" stroke="currentColor" strokeWidth="7" /></svg>
        </div>
        <h3>{t('auth.passwordResetSuccessTitle')}</h3>
        <p className="recovery-description">{t('auth.passwordResetSuccessDesc')}</p>
        <button type="button" className="continue-button" onClick={onSignIn}>{t('auth.readyContinueSignIn')}</button>
        <p className="recovery-demo">{t('auth.passwordUpdatedDemoFooter')}</p>
      </div>
    </RecoveryLayout>
  );
}

import React, { useEffect, useState } from 'react';
import RecoveryLayout from '../components/RecoveryLayout.jsx';
import PasswordInput from '../components/PasswordInput.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';

export default function ResetPassword({ expiresAt, onUpdated, onExpired }) {
  const { t, lang } = useI18n();
  const [values, setValues] = useState({ password: '', confirmation: '' });
  const [errors, setErrors] = useState({});
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const rules = [
    { key: 'auth.reqMin10', label: t('auth.reqMin10'), valid: values.password.length >= 10 },
    { key: 'auth.reqUpperLower', label: t('auth.reqUpperLower'), valid: /[A-Z]/.test(values.password) && /[a-z]/.test(values.password) },
    { key: 'auth.reqNumber', label: t('auth.reqNumber'), valid: /\d/.test(values.password) },
    { key: 'auth.reqSymbol', label: t('auth.reqSymbol'), valid: /[^A-Za-z0-9\s]/.test(values.password) },
  ];

  function change(event) {
    const { name, value } = event.target;
    setValues(current => ({ ...current, [name]: value }));
    setErrors(current => ({ ...current, [name]: undefined }));
  }

  function submit(event) {
    event.preventDefault();
    if (Date.now() >= expiresAt) { setNow(Date.now()); return; }
    const next = {};
    if (!rules.every(rule => rule.valid)) next.password = 'auth.meetAllRequirements';
    if (!values.confirmation) next.confirmation = 'auth.confirmNewPasswordRequired';
    else if (values.password !== values.confirmation) next.confirmation = 'auth.passwordsMismatch';
    setErrors(next);
    const invalid = Object.keys(next)[0];
    if (invalid) { document.getElementById(`reset-${invalid}`)?.focus(); return; }
    setValues({ password: '', confirmation: '' });
    onUpdated();
  }

  return (
    <RecoveryLayout eyebrow={t('auth.resetSecureEyebrow')} title={t('auth.resetDemoTitle')} description={t('auth.resetDemoDesc')}>
      <form className="recovery-form reset-form" noValidate onSubmit={submit}>
        {now >= expiresAt ? (
          <div className="recovery-error" role="alert">
            <strong>{t('auth.resetLinkExpired')}</strong>
            <p>{t('auth.requestNewLinkHint')}</p>
            <button type="button" className="text-button" onClick={onExpired}>{t('auth.requestAnotherLink')}</button>
          </div>
        ) : <>
          <PasswordInput id="reset-password" name="password" label={t('auth.newPasswordMinLabel')} placeholder={t('auth.newPasswordPlaceholder')}
            autoComplete="new-password" value={values.password} onChange={change} error={errors.password ? t(errors.password) : undefined} />
          <PasswordInput id="reset-confirmation" name="confirmation" label={t('auth.confirmNewPasswordLabel')} placeholder={t('auth.confirmNewPasswordPlaceholder')}
            autoComplete="new-password" value={values.confirmation} onChange={change} error={errors.confirmation ? t(errors.confirmation) : undefined} />
          <aside className="recovery-info password-requirements">
            <h3>{t('auth.passwordRequirementsTitle')}</h3>
            <ul>{rules.map(rule => <li key={rule.key} className={rule.valid ? 'requirement-met' : ''}>
              <span aria-hidden="true">{rule.valid ? '✓' : '○'}</span> {rule.label}
              <span className="sr-only">{rule.valid ? (lang === 'en' ? ' (met)' : ' (terpenuhi)') : (lang === 'en' ? ' (not met)' : ' (belum terpenuhi)')}</span>
            </li>)}</ul>
          </aside>
          <button type="submit" className="continue-button">{t('auth.updatePasswordBtn')}</button>
          <p className="reset-session-note">{t('auth.resetSessionNote')}</p>
        </>}
        <p className="recovery-demo">{t('auth.resetDemoFooter')}</p>
      </form>
    </RecoveryLayout>
  );
}

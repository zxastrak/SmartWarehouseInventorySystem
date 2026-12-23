import React, { useState } from 'react';
import BrandPanel from '../components/BrandPanel.jsx';
import SignUpSteps from '../components/SignUpSteps.jsx';
import FormField from '../components/FormField.jsx';
import CardboardSilhouette from '../components/CardboardSilhouette.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import LanguageSwitcher from '../i18n/LanguageSwitcher.jsx';

const initialValues = { fullName: '', email: '', phone: '', jobTitle: '' };

export function validateManager(values, t) {
  const errors = {};
  if (values.fullName.trim().length < 2) errors.fullName = t ? t('auth.invalidFullName') : 'Enter your full name (at least 2 characters).';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) errors.email = t ? t('auth.invalidEmail') : 'Enter a valid work email address.';
  const phone = values.phone.replace(/[\s().-]/g, '');
  if (!/^\+?\d{8,15}$/.test(phone)) errors.phone = t ? t('auth.invalidPhone') : 'Enter a valid phone number (8–15 digits).';
  if (!values.jobTitle.trim()) errors.jobTitle = t ? t('auth.emptyJobTitle') : 'Enter your job title.';
  return errors;
}

export default function SignUp({ onContinue, onSignIn, initialData }) {
  const { t } = useI18n();
  const [values, setValues] = useState(initialData ?? initialValues);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');

  function handleChange(event) {
    const { name, value } = event.target;
    setValues(current => ({ ...current, [name]: value }));
    setErrors(current => ({ ...current, [name]: undefined }));
    setNotice('');
  }

  function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validateManager(values, t);
    setErrors(nextErrors);
    setNotice('');
    const firstInvalid = Object.keys(nextErrors)[0];
    if (firstInvalid) {
      document.getElementById(firstInvalid)?.focus();
      return;
    }
    const manager = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]));
    // Connect to the Warehouse page later via this callback. No account is created here.
    if (onContinue) onContinue(manager);
    else setNotice('Manager details are valid. Warehouse setup will be available in the next page. No account has been created yet.');
  }

  function handleSignIn(event) {
    if (onSignIn) { event.preventDefault(); onSignIn(); }
    else {
      event.preventDefault();
      setNotice('The Sign In page is not available yet.');
    }
  }

  return (
    <main className="signup-layout">
      <BrandPanel />
      <section className="form-panel" aria-labelledby="signup-title" style={{ position: 'relative' }}>
        <LanguageSwitcher variant="auth-pill" />
        <CardboardSilhouette />
        <div className="signup-content" style={{ position: 'relative', zIndex: 1 }}>
          <header className="signup-header">
            <p className="form-eyebrow">{t('auth.signupEyebrow')}</p>
            <h2 id="signup-title">{t('auth.signupTitle')}</h2>
            <p className="form-description">{t('auth.signupSubtitle')}</p>
          </header>
          <SignUpSteps />
          <form className="manager-form" noValidate onSubmit={handleSubmit}>
            <FormField name="fullName" label={t('auth.fullNameLabel')} placeholder={t('auth.fullNamePlaceholder')} autoComplete="name" maxLength={100} value={values.fullName} error={errors.fullName} onChange={handleChange} />
            <FormField name="email" label={t('auth.workEmailLabel')} type="email" placeholder={t('auth.workEmailPlaceholder')} autoComplete="email" maxLength={254} value={values.email} error={errors.email} onChange={handleChange} />
            <FormField name="phone" label={t('auth.phoneLabel')} type="tel" placeholder={t('auth.phonePlaceholder')} autoComplete="tel" maxLength={25} value={values.phone} error={errors.phone} onChange={handleChange} />
            <FormField name="jobTitle" label={t('auth.jobTitleLabel')} placeholder={t('auth.jobTitlePlaceholder')} autoComplete="organization-title" maxLength={100} value={values.jobTitle} error={errors.jobTitle} onChange={handleChange} />
            <button className="continue-button" type="submit">{t('auth.continueToWarehouse')}</button>
          </form>
          <p className="signin-prompt">{t('auth.alreadyHaveAccount')} <a href="/sign-in" onClick={handleSignIn}>{t('auth.signIn')}</a></p>
          {notice && <p className="form-notice" role="status">{notice}</p>}
        </div>
      </section>
    </main>
  );
}

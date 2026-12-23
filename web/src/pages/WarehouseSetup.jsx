import React, { useState } from 'react';
import BrandPanel from '../components/BrandPanel.jsx';
import SignUpSteps from '../components/SignUpSteps.jsx';
import FormField from '../components/FormField.jsx';
import CardboardSilhouette from '../components/CardboardSilhouette.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import LanguageSwitcher from '../i18n/LanguageSwitcher.jsx';

const timeZones = [
  { value: 'Asia/Jakarta', label: 'Asia/Jakarta · GMT+7' },
  { value: 'Asia/Makassar', label: 'Asia/Makassar · GMT+8' },
  { value: 'Asia/Jayapura', label: 'Asia/Jayapura · GMT+9' },
];

const initialValues = {
  organization: '',
  warehouseName: '',
  warehouseCode: '',
  city: '',
  timeZone: 'Asia/Jakarta',
};

function validateWarehouse(values, t) {
  const errors = {};
  if (String(values.organization ?? '').trim().length < 2) {
    errors.organization = t('auth.invalidOrganization');
  }
  if (String(values.warehouseName ?? '').trim().length < 2) {
    errors.warehouseName = t('auth.invalidWarehouseName');
  }
  if (!/^[A-Za-z0-9_-]{2,20}$/.test(String(values.warehouseCode ?? '').trim())) {
    errors.warehouseCode = t('auth.invalidWarehouseCode');
  }
  if (String(values.city ?? '').trim().length < 2) {
    errors.city = t('auth.invalidCity');
  }
  if (!timeZones.some(zone => zone.value === values.timeZone)) {
    errors.timeZone = t('auth.invalidTimeZone');
  }
  return errors;
}

export default function WarehouseSetup({ initialData, onBack, onContinue }) {
  const { t } = useI18n();
  const [values, setValues] = useState(() => ({ ...initialValues, ...(initialData || {}) }));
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
    const nextErrors = validateWarehouse(values, t);
    setErrors(nextErrors);
    setNotice('');
    const firstInvalid = Object.keys(nextErrors)[0];
    if (firstInvalid) {
      document.getElementById(firstInvalid)?.focus();
      return;
    }
    const warehouse = Object.fromEntries(
      Object.entries(values).map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value])
    );
    // Connect the Security page here after its design is implemented.
    if (onContinue) onContinue(warehouse);
    else setNotice('Warehouse details are valid. The Security step is not available yet. No account has been created.');
  }

  return (
    <main className="signup-layout">
      <BrandPanel />
      <section className="form-panel warehouse-panel" aria-labelledby="warehouse-title" style={{ position: 'relative' }}>
        <LanguageSwitcher variant="auth-pill" />
        <CardboardSilhouette />
        <div className="signup-content" style={{ position: 'relative', zIndex: 1 }}>
          <header className="signup-header">
            <p className="form-eyebrow">{t('auth.signupEyebrow')}</p>
            <h2 id="warehouse-title">{t('auth.warehouseTitle')}</h2>
            <p className="form-description">{t('auth.warehouseSubtitle')}</p>
          </header>
          <SignUpSteps activeStep={2} />
          <form className="manager-form warehouse-form" noValidate onSubmit={handleSubmit}>
            <FormField
              name="organization" label={t('auth.organizationLabel')}
              placeholder={t('auth.organizationPlaceholder')}
              autoComplete="organization" maxLength={120}
              value={values.organization} error={errors.organization} onChange={handleChange}
            />
            <FormField
              name="warehouseName" label={t('auth.warehouseNameLabel')}
              placeholder={t('auth.warehouseNamePlaceholder')} maxLength={100}
              value={values.warehouseName} error={errors.warehouseName} onChange={handleChange}
            />
            <FormField
              name="warehouseCode" label={t('auth.warehouseCodeLabel')}
              placeholder={t('auth.warehouseCodePlaceholder')} maxLength={20} autoCapitalize="characters"
              value={values.warehouseCode} error={errors.warehouseCode} onChange={handleChange}
            />
            <div className="warehouse-two-columns">
              <FormField
                name="city" label={t('auth.cityLabel')} placeholder={t('auth.cityPlaceholder')}
                autoComplete="address-level2" maxLength={100}
                value={values.city} error={errors.city} onChange={handleChange}
              />
              <div className="form-field">
                <label htmlFor="timeZone">{t('auth.timeZoneLabel')} <span className="required-mark" aria-hidden="true">*</span></label>
                <select
                  id="timeZone" name="timeZone" required value={values.timeZone}
                  aria-invalid={Boolean(errors.timeZone)}
                  aria-describedby={errors.timeZone ? 'timeZone-error' : undefined}
                  onChange={handleChange}
                >
                  {timeZones.map(zone => <option key={zone.value} value={zone.value}>{zone.label}</option>)}
                </select>
                {errors.timeZone && <p id="timeZone-error" className="field-error">{errors.timeZone}</p>}
              </div>
            </div>
            <div className="warehouse-actions">
              <button type="button" className="back-button" onClick={() => onBack?.(values)}>{t('auth.back')}</button>
              <button type="submit" className="continue-button">{t('auth.continueToSecurity')}</button>
            </div>
            {notice && <p className="form-notice warehouse-notice" role="status">{notice}</p>}
          </form>
        </div>
      </section>
    </main>
  );
}

import React from 'react';
import { useI18n } from '../i18n/I18nContext.jsx';

export default function BrandPanel() {
  const { t } = useI18n();
  return (
    <aside className="brand-panel" aria-label="SUSUNO Manager Workspace">
      <div className="brand-content">
        <img className="brand-logo" src="/assets/susuno-logo.png" alt="SUSUNO" />
        <p className="brand-eyebrow">{t('auth.brandEyebrow')}</p>
        <h1>{t('auth.brandTitleLine1')}<br className="desktop-break" /> {t('auth.brandTitleLine2')}</h1>
        <p className="brand-description">{t('auth.brandDescriptionLine1')}<br className="desktop-break" /> {t('auth.brandDescriptionLine2')}</p>
        <div className="brand-cards">
          <div className="brand-card"><span>{t('auth.brandCard1Eyebrow')}</span><strong>{t('auth.brandCard1Title')}</strong></div>
          <div className="brand-card"><span>{t('auth.brandCard2Eyebrow')}</span><strong>{t('auth.brandCard2Title')}</strong></div>
        </div>
      </div>
    </aside>
  );
}

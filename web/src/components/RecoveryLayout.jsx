import React from 'react';
import BrandPanel from './BrandPanel.jsx';
import BoxSilhouette from './BoxSilhouette.jsx';
import LanguageSwitcher from '../i18n/LanguageSwitcher.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';
import '../styles/recovery.css';

export default function RecoveryLayout({ eyebrow, title, description, children }) {
  const { t } = useI18n();
  return (
    <main className="signup-layout">
      <BrandPanel />
      <section className="form-panel recovery-panel" aria-labelledby="recovery-title" style={{ position: 'relative' }}>
        <LanguageSwitcher variant="auth-pill" />
        <BoxSilhouette />
        <div className="signup-content" style={{ position: 'relative', zIndex: 1 }}>
          <header className="signup-header">
            <p className="form-eyebrow">{eyebrow || t('auth.recoveryEyebrow')}</p>
            <h2 id="recovery-title">{title}</h2>
            <p className="form-description">{description}</p>
          </header>
          {children}
        </div>
      </section>
    </main>
  );
}

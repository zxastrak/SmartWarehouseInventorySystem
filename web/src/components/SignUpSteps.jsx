import React from 'react';
import { useI18n } from '../i18n/I18nContext.jsx';

const stepKeys = ['auth.stepManager', 'auth.stepWarehouse', 'auth.stepSecurity'];

export default function SignUpSteps({ activeStep = 1 }) {
  const { t } = useI18n();
  return (
    <ol className="signup-steps" aria-label="Registration steps">
      {stepKeys.map((key, index) => {
        const number = index + 1;
        const className = number === activeStep ? 'active' : number < activeStep ? 'completed' : '';
        return (
          <li key={key} className={className} aria-current={number === activeStep ? 'step' : undefined}>
            <span className="step-number">{number}</span>
            <span className="step-label">{t(key)}</span>
          </li>
        );
      })}
    </ol>
  );
}

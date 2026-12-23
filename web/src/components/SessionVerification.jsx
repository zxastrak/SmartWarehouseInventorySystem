import React, { useState } from "react";
import { useI18n } from "../i18n/I18nContext.jsx";
import LanguageSwitcher from "../i18n/LanguageSwitcher.jsx";
import "../styles/staffSettings.css";

export default function SessionVerification({ onVerify, onCancel }) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const [errorKey, setErrorKey] = useState("");

  function submit(e) {
    e.preventDefault();
    if (code !== "123456") {
      setErrorKey("auth.twoStepInvalid");
      return;
    }
    onVerify();
  }

  return (
    <main className="ss-verification" style={{ position: "relative" }}>
      <LanguageSwitcher variant="auth-pill" />
      <form className="dashboard-card" onSubmit={submit}>
        <img src="/assets/susuno-logo.png" alt="SUSUNO" />
        <h1>{t("auth.twoStepTitle")}</h1>
        <p>{t("auth.twoStepDesc")}</p>
        <label>
          {t("auth.verificationCodeLabel")}
          <input
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            value={code}
            onChange={(e) => {
              setCode(e.target.value.replace(/\D/g, ""));
              setErrorKey("");
            }}
            autoFocus
            required
          />
        </label>
        {errorKey && (
          <p className="field-error" role="alert">
            {t(errorKey)}
          </p>
        )}
        <p className="ss-muted">{t("auth.twoStepDemoHint")}</p>
        <div className="ss-actions">
          <button type="button" className="inbound-secondary" onClick={onCancel}>
            {t("auth.backToSignIn")}
          </button>
          <button className="inbound-primary">{t("auth.verifyAndContinue")}</button>
        </div>
      </form>
    </main>
  );
}

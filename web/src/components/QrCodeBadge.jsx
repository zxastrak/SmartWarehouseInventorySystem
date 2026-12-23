import React, { useEffect, useState } from "react";
import QRCode from "qrcode";

export default function QrCodeBadge({ code, size = 48 }) {
  const [src, setSrc] = useState("");
  const cleanCode = String(code || "").trim();

  useEffect(() => {
    if (!cleanCode) {
      setSrc("");
      return;
    }
    let active = true;
    QRCode.toDataURL(cleanCode, { width: size * 2, margin: 1 })
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => {
        if (active) setSrc("");
      });
    return () => {
      active = false;
    };
  }, [cleanCode, size]);

  if (!cleanCode) return null;

  return (
    <div className="qr-code-badge" title={cleanCode}>
      {src ? (
        <img src={src} alt={`QR ${cleanCode}`} width={size} height={size} />
      ) : (
        <span className="qr-code-placeholder" style={{ width: size, height: size }}>
          QR
        </span>
      )}
      <span className="qr-code-label">{cleanCode}</span>
    </div>
  );
}

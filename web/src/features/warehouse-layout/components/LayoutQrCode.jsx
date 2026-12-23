import React, { useEffect, useState } from 'react';
import { getQrDataUrl } from '../utils/qrLabel.js';

/**
 * Menampilkan gambar QR Code yang tajam untuk setiap Rak dan Slot.
 */
export default function LayoutQrCode({ code, size = 72, className = '', style = {} }) {
  const cleanCode = String(code || '').trim().toUpperCase();
  const [src, setSrc] = useState('');

  useEffect(() => {
    let active = true;
    if (!cleanCode) {
      setSrc('');
      return undefined;
    }

    getQrDataUrl(cleanCode, Math.max(120, size * 2))
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => {
        if (active) setSrc('');
      });

    return () => {
      active = false;
    };
  }, [cleanCode, size]);

  if (!cleanCode) return null;

  return (
    <div
      className={className}
      style={{
        width: size,
        height: size,
        borderRadius: 8,
        border: '1px solid #d0d7c7',
        backgroundColor: '#ffffff',
        padding: 3,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        boxSizing: 'border-box',
        ...style,
      }}
      title={`QR Code: ${cleanCode}`}
    >
      {src ? (
        <img
          src={src}
          alt={`QR Code ${cleanCode}`}
          style={{ width: '100%', height: '100%', display: 'block', objectFit: 'contain' }}
        />
      ) : (
        <span style={{ fontSize: '0.62rem', fontWeight: 700, color: '#525c48' }}>QR</span>
      )}
    </div>
  );
}

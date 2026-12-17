import React from 'react';

/** Decorative warehouse cardboard box silhouette rendered at the bottom-right of auth panels. */
export default function BoxSilhouette() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 360 240"
      fill="none"
      style={{
        position: 'absolute',
        bottom: 0,
        right: 0,
        width: '680px',
        maxWidth: '75%',
        height: 'auto',
        pointerEvents: 'none',
        zIndex: 0,
        opacity: 0.45,
      }}
    >
      <rect x="130" y="34" width="92" height="82" rx="4" fill="#cbd5e1" />
      <rect x="168" y="34" width="16" height="22" fill="#e2e8f0" />
      <rect x="232" y="54" width="88" height="74" rx="4" fill="#d5dde7" />
      <rect x="268" y="54" width="16" height="20" fill="#e2e8f0" />
      <rect x="78" y="102" width="106" height="86" rx="4" fill="#dce3ec" />
      <rect x="123" y="102" width="16" height="22" fill="#eef2f6" />
      <rect x="192" y="114" width="144" height="126" rx="4" fill="#cbd5e1" />
      <rect x="256" y="114" width="18" height="26" fill="#e2e8f0" />
      <rect x="34" y="168" width="108" height="72" rx="4" fill="#e2e8f0" />
      <rect x="80" y="168" width="16" height="18" fill="#f1f5f9" />
      <rect x="148" y="156" width="98" height="84" rx="4" fill="#d5dde7" />
      <rect x="189" y="156" width="16" height="20" fill="#eef2f6" />
      <rect x="268" y="182" width="92" height="58" rx="4" fill="#dce3ec" />
      <rect x="306" y="182" width="16" height="16" fill="#f1f5f9" />
    </svg>
  );
}

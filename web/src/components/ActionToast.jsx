import React, { useEffect, useRef } from "react";

/**
 * Floating success toast with dark green background and light green text.
 * Uses popover="manual" when supported so it renders in the browser Top Layer above <dialog> modals.
 */
export default function ActionToast({ message, onClose, duration = 3000 }) {
  const toastRef = useRef(null);

  useEffect(() => {
    const el = toastRef.current;
    if (!el || typeof el.showPopover !== "function") return;
    if (message) {
      try {
        if (el.matches(":popover-open")) el.hidePopover();
        el.showPopover();
      } catch {
        // Ignore popover state errors in non-supporting environments
      }
    } else {
      try {
        if (el.matches(":popover-open")) el.hidePopover();
      } catch {
        // Ignore
      }
    }
  }, [message]);

  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(() => {
      if (onClose) onClose();
    }, duration);
    return () => clearTimeout(timer);
  }, [message, duration, onClose]);

  if (!message) return null;

  return (
    <div
      ref={toastRef}
      popover="manual"
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        inset: "auto",
        top: "20px",
        left: "50%",
        transform: "translateX(-50%)",
        margin: 0,
        zIndex: 2147483647,
        backgroundColor: "#166534",
        color: "#bcf0ba",
        border: "1px solid #2e7d6b",
        borderRadius: "12px",
        padding: "10px 18px",
        fontSize: "0.9rem",
        fontWeight: 700,
        display: "flex",
        alignItems: "center",
        gap: "8px",
        boxShadow: "0 8px 24px rgba(0, 0, 0, 0.18)",
        pointerEvents: "none",
        whiteSpace: "nowrap",
      }}
    >
      <span aria-hidden="true">✓</span>
      <span>{message}</span>
    </div>
  );
}

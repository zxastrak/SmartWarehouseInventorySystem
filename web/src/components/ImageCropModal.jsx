import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nContext.jsx';
import '../styles/imageCrop.css';

const ASPECT_OPTIONS = [
  { id: '1:1', label: '1:1', value: 1 },
  { id: '4:3', label: '4:3', value: 4 / 3 },
  { id: '16:9', label: '16:9', value: 16 / 9 },
];

export default function ImageCropModal({
  src,
  aspectRatio = 1,
  allowAspectSwitch = false,
  circular = false,
  maxOutputSize = 640,
  quality = 0.86,
  onConfirm,
  onCancel,
}) {
  const { t } = useI18n();
  const [ratio, setRatio] = useState(aspectRatio);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const draggingRef = useRef(null);
  const dialogRef = useRef(null);

  useEffect(() => {
    setRatio(aspectRatio);
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  }, [src, aspectRatio]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (src) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [src]);

  const frameSize = useMemo(() => {
    const maxW = 240;
    const maxH = 240;
    if (ratio >= 1) {
      const w = maxW;
      const h = Math.round(maxW / ratio);
      return { w, h };
    }
    const h = maxH;
    const w = Math.round(maxH * ratio);
    return { w, h };
  }, [ratio]);

  // Base scale so the image covers the crop frame at zoom=1
  const baseScale = useMemo(() => {
    if (!natural.w || !natural.h) return 1;
    const rotated = rotation % 180 !== 0;
    const imgW = rotated ? natural.h : natural.w;
    const imgH = rotated ? natural.w : natural.h;
    return Math.max(frameSize.w / imgW, frameSize.h / imgH);
  }, [natural, rotation, frameSize]);

  if (!src) return null;

  const effectiveScale = baseScale * zoom;

  function handlePointerDown(e) {
    e.preventDefault();
    draggingRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }

  function handlePointerMove(e) {
    if (!draggingRef.current) return;
    const dx = e.clientX - draggingRef.current.startX;
    const dy = e.clientY - draggingRef.current.startY;
    setOffset({
      x: draggingRef.current.origX + dx,
      y: draggingRef.current.origY + dy,
    });
  }

  function handlePointerUp() {
    draggingRef.current = null;
  }

  function handleApply() {
    if (!natural.w || !natural.h) return;
    const outW = ratio >= 1 ? maxOutputSize : Math.round(maxOutputSize * ratio);
    const outH = ratio >= 1 ? Math.round(maxOutputSize / ratio) : maxOutputSize;

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);

    const img = new Image();
    img.onload = () => {
      const scaleFactor = outW / frameSize.w;
      ctx.save();
      ctx.translate(outW / 2 + offset.x * scaleFactor, outH / 2 + offset.y * scaleFactor);
      ctx.rotate((rotation * Math.PI) / 180);
      const drawScale = effectiveScale * scaleFactor;
      ctx.scale(drawScale, drawScale);
      ctx.drawImage(img, -natural.w / 2, -natural.h / 2);
      ctx.restore();

      const resultUrl = canvas.toDataURL('image/jpeg', quality);
      onConfirm?.(resultUrl);
    };
    img.src = src;
  }

  return (
    <dialog
      ref={dialogRef}
      className="susuno-crop-native-dialog"
      aria-labelledby="susuno-crop-title"
      onCancel={(e) => {
        e.preventDefault();
        onCancel?.();
      }}
    >
      <div className="susuno-crop-dialog">
        <div className="susuno-crop-header">
          <div>
            <h3 id="susuno-crop-title">{t('imageCrop.title')}</h3>
            <p>{t('imageCrop.subtitle')}</p>
          </div>
          <button type="button" className="susuno-crop-close" aria-label={t('common.close')} onClick={onCancel}>
            ✕
          </button>
        </div>

        <div
          className="susuno-crop-stage"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <img
            src={src}
            alt="Crop preview"
            className="susuno-crop-img"
            draggable={false}
            onLoad={(e) => {
              setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight });
            }}
            style={{
              transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px)) rotate(${rotation}deg) scale(${effectiveScale})`,
            }}
          />
          <div
            className={`susuno-crop-frame${circular ? ' is-circular' : ''}`}
            style={{ width: `${frameSize.w}px`, height: `${frameSize.h}px` }}
          >
            <div className="susuno-crop-grid" />
          </div>
        </div>

        <div className="susuno-crop-controls">
          <div className="susuno-crop-row">
            <label className="susuno-crop-zoom-label">
              <span>{t('imageCrop.zoom')}</span>
              <input
                type="range"
                min="1"
                max="3"
                step="0.05"
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
              />
              <span>{zoom.toFixed(1)}×</span>
            </label>
            <div className="susuno-crop-btn-group">
              <button
                type="button"
                className="susuno-crop-chip"
                onClick={() => setRotation((r) => (r + 90) % 360)}
              >
                ↻ {t('imageCrop.rotate')}
              </button>
              <button
                type="button"
                className="susuno-crop-chip"
                onClick={() => {
                  setZoom(1);
                  setRotation(0);
                  setOffset({ x: 0, y: 0 });
                }}
              >
                {t('imageCrop.reset')}
              </button>
            </div>
          </div>

          {allowAspectSwitch && (
            <div className="susuno-crop-row">
              <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--susuno-muted, #596153)' }}>
                {t('imageCrop.ratio')}
              </span>
              <div className="susuno-crop-btn-group">
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`susuno-crop-chip${Math.abs(ratio - opt.value) < 0.01 ? ' is-active' : ''}`}
                    onClick={() => {
                      setRatio(opt.value);
                      setOffset({ x: 0, y: 0 });
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="susuno-crop-actions">
          <button type="button" className="inbound-secondary" onClick={onCancel}>
            {t('imageCrop.cancel')}
          </button>
          <button type="button" className="inbound-primary" onClick={handleApply}>
            {t('imageCrop.apply')}
          </button>
        </div>
      </div>
    </dialog>
  );
}

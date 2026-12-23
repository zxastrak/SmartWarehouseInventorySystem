/**
 * Slot Configuration Drawer (Sidebar Kanan)
 * Sliding sidebar from right to configure modular slot dimensions (Length x Depth x Height in cm).
 * Includes an interactive 3D/Isometric box illustration that updates dynamically.
 */

import React, { useState, useEffect } from 'react';

const PRESETS = [
  {
    name: 'Modular Tote (Rekomendasi)',
    lengthCm: 70,
    depthCm: 50,
    heightCm: 40,
    desc: 'Keranjang modular standar gudang modern',
  },
  {
    name: 'Euro Box (KLT)',
    lengthCm: 60,
    depthCm: 40,
    heightCm: 32,
    desc: 'Standar logistik industri manufaktur & e-commerce',
  },
  {
    name: 'Standard Pallet',
    lengthCm: 120,
    depthCm: 100,
    heightCm: 140,
    desc: 'Footprint palet kargo gudang besar (1.2 Ã— 1.0 m)',
  },
  {
    name: 'Small Parcel Bin',
    lengthCm: 40,
    depthCm: 30,
    heightCm: 25,
    desc: 'Wadah part kecil / suku cadang / farmasi',
  },
];

const COLOR_PRESETS = [
  { hex: '#2e5b32', name: 'Olive Green (Standar)' },
  { hex: '#2563eb', name: 'Royal Blue (Fast-Moving)' },
  { hex: '#d97706', name: 'Amber Orange (Buffer)' },
  { hex: '#7c3aed', name: 'Indigo Purple (Promo)' },
  { hex: '#dc2626', name: 'Crimson Red (Fragile/Hazmat)' },
  { hex: '#449e8a', name: 'Emerald (Segar/Pangan)' },
  { hex: '#0891b2', name: 'Cyan (Alkes/Farmasi)' },
  { hex: '#475569', name: 'Slate Gray (Bahan Baku)' },
];

export default function SlotConfigDrawer({
  isOpen,
  initialConfig = { lengthMm: 700, depthMm: 500, heightMm: 400 },
  activeColor = '#449e8a',
  onColorChange,
  activeLevelCount = 3,
  onLevelCountChange,
  isFillSlotMode = false,
  onToggleFillSlotMode,
  mergeSlots = false,
  onMergeSlotsChange,
  splitIntoSeparateRacks = false,
  onSplitIntoSeparateRacksChange,
  warehouseHeightMm = 10000,
  onClose,
  onSave,
}) {
  const [lengthCm, setLengthCm] = useState(70);
  const [depthCm, setDepthCm] = useState(50);
  const [heightCm, setHeightCm] = useState(40);
  const [maxWeightKg, setMaxWeightKg] = useState('');
  const [color, setColor] = useState(activeColor);
  const [levelCount, setLevelCount] = useState(activeLevelCount || 3);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen && initialConfig) {
      setLengthCm(Math.round((initialConfig.lengthMm || 700) / 10));
      setDepthCm(Math.round((initialConfig.depthMm || 500) / 10));
      setHeightCm(Math.round((initialConfig.heightMm || 400) / 10));
      setMaxWeightKg(
        initialConfig.maxWeightKg != null && Number(initialConfig.maxWeightKg) > 0
          ? String(initialConfig.maxWeightKg)
          : ''
      );
      setError('');
    }
  }, [isOpen, initialConfig]);

  useEffect(() => {
    if (isOpen && activeColor) {
      setColor(activeColor);
    }
  }, [isOpen, activeColor]);

  useEffect(() => {
    if (isOpen && activeLevelCount) {
      setLevelCount(activeLevelCount);
    }
  }, [isOpen, activeLevelCount]);

  if (!isOpen) return null;

  // Batas aman atap gudang: Tinggi Gudang - 1.5 M (1500 mm)
  const maxSafeHeightMm = Math.max(1000, warehouseHeightMm - 1500);
  const currentSlotHMm = Math.max(50, (Number(heightCm) || 40) * 10);
  const maxLevels = Math.max(1, Math.floor(maxSafeHeightMm / currentSlotHMm));

  const applyPreset = (preset) => {
    setLengthCm(preset.lengthCm);
    setDepthCm(preset.depthCm);
    setHeightCm(preset.heightCm);
    const nextMaxLevels = Math.max(1, Math.floor(maxSafeHeightMm / Math.max(50, preset.heightCm * 10)));
    if (levelCount > nextMaxLevels) {
      setLevelCount(nextMaxLevels);
      if (onLevelCountChange) onLevelCountChange(nextMaxLevels);
    }
    setError('');
  };

  const handleSubmit = (e) => {
    if (e) e.preventDefault();
    const l = parseFloat(lengthCm);
    const d = parseFloat(depthCm);
    const h = parseFloat(heightCm);

    if (isNaN(l) || l < 10 || l > 500) {
      setError('Panjang slot harus antara 10 cm sampai 500 cm.');
      return;
    }
    if (isNaN(d) || d < 10 || d > 500) {
      setError('Lebar/kedalaman slot harus antara 10 cm sampai 500 cm.');
      return;
    }
    if (isNaN(h) || h < 5 || h > 500) {
      setError('Tinggi slot harus antara 5 cm sampai 500 cm.');
      return;
    }

    const trimmedWeight = String(maxWeightKg || '').trim();
    const parsedWeight = trimmedWeight === '' ? null : parseFloat(trimmedWeight);
    if (parsedWeight !== null && (isNaN(parsedWeight) || parsedWeight <= 0)) {
      setError('Beban maksimal per slot harus lebih dari 0 kg atau dikosongkan.');
      return;
    }

    if (onColorChange && color) {
      onColorChange(color);
    }

    onSave({
      lengthMm: Math.round(l * 10),
      depthMm: Math.round(d * 10),
      heightMm: Math.round(h * 10),
      maxWeightKg: parsedWeight !== null ? Number(parsedWeight.toFixed(2)) : null,
    });
    onClose();
  };

  // Isometric SVG 3D Box calculations
  const numL = Math.max(10, Math.min(200, parseFloat(lengthCm) || 70));
  const numD = Math.max(10, Math.min(200, parseFloat(depthCm) || 50));
  const numH = Math.max(10, Math.min(200, parseFloat(heightCm) || 40));

  // Aspect-ratio scaling to fit nicely in 320x170 box
  const maxDim = Math.max(numL, numD, numH * 1.5, 60);
  const scale = 80 / maxDim;

  const w = numL * scale;
  const d = numD * scale * 0.75;
  const h = numH * scale * 0.65;

  const originX = 160;
  const originY = 125;

  const pFront = { x: originX, y: originY };
  const pRight = { x: originX + w * 0.866, y: originY - w * 0.5 };
  const pLeft = { x: originX - d * 0.866, y: originY - d * 0.5 };
  const pBack = { x: pLeft.x + (pRight.x - pFront.x), y: pLeft.y + (pRight.y - pFront.y) };

  const pFrontTop = { x: pFront.x, y: pFront.y - h };
  const pRightTop = { x: pRight.x, y: pRight.y - h };
  const pLeftTop = { x: pLeft.x, y: pLeft.y - h };
  const pBackTop = { x: pBack.x, y: pBack.y - h };

  return (
    <div
      className="layout-drawer-panel slot-config-drawer"
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        width: '440px',
        maxWidth: '100%',
        backgroundColor: '#ffffff',
        boxShadow: '-6px 0 20px rgba(0, 0, 0, 0.12)',
        borderLeft: '1px solid #e2e8f0',
        zIndex: 550,
        display: 'flex',
        flexDirection: 'column',
        animation: 'slideInRight 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
        {/* Drawer Header */}
        <div
          style={{
            padding: '1.1rem 1.25rem',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#fafaf9',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: '#191d17' }}>
                Atur Ukuran Slot Gudang
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#737b6c' }}>
                Dimensi acuan grid denah & ukuran kompartemen rak
              </p>
            </div>
          </div>
          <button
            type="button"
            className="layout-modal-close"
            onClick={onClose}
            title="Tutup Panel"
            style={{
              background: 'none',
              border: 'none',
              fontSize: '1.2rem',
              cursor: 'pointer',
              color: '#737b6c',
              padding: '4px 8px',
              borderRadius: '4px',
            }}
          >
            ✕
          </button>
        </div>

        {/* Drawer Body */}
        <div style={{ flex: 1, overflowY: 'hidden', padding: '0.85rem 1.15rem' }}>
          {/* Information Box */}
          <div
            style={{
              padding: '10px 14px',
              marginBottom: '1rem',
              backgroundColor: '#bcf0ba',
              border: '1px solid #bcf0ba',
              borderRadius: 8,
              fontSize: '0.78rem',
              color: '#047857',
              lineHeight: 1.45,
            }}
          >
            <strong>Panduan Slot Modular:</strong> Ukuran slot ini menjadi standar grid snapping saat menambahkan rak baru dan menentukan pembagian kompartemen penyimpanan fisik di gudang.
          </div>
          {/* 1. Interactive 3D Box Illustration */}
          <div
            style={{
              background: 'linear-gradient(135deg, #f8f9f5 0%, #edf1e6 100%)',
              border: '1px solid #d4dec4',
              borderRadius: 12,
              padding: '12px 8px',
              marginBottom: 18,
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#2e5b32', textTransform: 'uppercase', marginBottom: 4 }}>
              Ilustrasi Kotak Slot Modular: {lengthCm} Ã— {depthCm} Ã— {heightCm} cm
            </div>

            <svg viewBox="0 0 320 170" style={{ width: '100%', height: '150px', overflow: 'visible' }}>
              {/* Back & Base shadow */}
              <polygon
                points={`${pFront.x},${pFront.y} ${pRight.x},${pRight.y} ${pBack.x},${pBack.y} ${pLeft.x},${pLeft.y}`}
                fill="rgba(0, 0, 0, 0.05)"
              />

              {/* Front-Left Face (Depth Y) */}
              <polygon
                points={`${pFront.x},${pFront.y} ${pLeft.x},${pLeft.y} ${pLeftTop.x},${pLeftTop.y} ${pFrontTop.x},${pFrontTop.y}`}
                fill={`${color}30`}
                stroke={color}
                strokeWidth="1.8"
                strokeLinejoin="round"
              />

              {/* Front-Right Face (Length X) */}
              <polygon
                points={`${pFront.x},${pFront.y} ${pRight.x},${pRight.y} ${pRightTop.x},${pRightTop.y} ${pFrontTop.x},${pFrontTop.y}`}
                fill={`${color}20`}
                stroke={color}
                strokeWidth="1.8"
                strokeLinejoin="round"
              />

              {/* Top Face */}
              <polygon
                points={`${pFrontTop.x},${pFrontTop.y} ${pRightTop.x},${pRightTop.y} ${pBackTop.x},${pBackTop.y} ${pLeftTop.x},${pLeftTop.y}`}
                fill={`${color}45`}
                stroke={color}
                strokeWidth="2"
                strokeLinejoin="round"
              />

              {/* Length (X) Dimension Arrow & Label */}
              <text
                x={(pFront.x + pRight.x) / 2 + 10}
                y={(pFront.y + pRight.y) / 2 + 14}
                fill="#4c1d95"
                fontSize="11"
                fontWeight="700"
              >
                Panjang: {lengthCm} cm
              </text>

              {/* Depth (Y) Dimension Arrow & Label */}
              <text
                x={(pFront.x + pLeft.x) / 2 - 20}
                y={(pFront.y + pLeft.y) / 2 + 14}
                fill="#4c1d95"
                fontSize="11"
                fontWeight="700"
                textAnchor="end"
              >
                Lebar: {depthCm} cm
              </text>

              {/* Height (Z) Dimension Arrow & Label */}
              <text
                x={pBackTop.x}
                y={pBackTop.y - 12}
                fill="#2e5b32"
                fontSize="11"
                fontWeight="700"
                textAnchor="middle"
              >
                Tinggi (Z): {heightCm} cm
              </text>
            </svg>
          </div>

          {/* 2. Preset Selection */}
          <div style={{ marginBottom: 18 }}>
            <label
              style={{
                display: 'block',
                fontSize: '0.75rem',
                fontWeight: 700,
                color: '#2e5b32',
                marginBottom: 8,
                textTransform: 'uppercase',
                letterSpacing: '0.3px',
              }}
            >
              Pilih Ukuran Standar Cepat:
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {PRESETS.map((p) => {
                const isSelected = p.lengthCm === parseFloat(lengthCm) && p.depthCm === parseFloat(depthCm);
                return (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => applyPreset(p)}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: isSelected ? '2px solid #449e8a' : '1px solid #d4dacb',
                      backgroundColor: isSelected ? '#bcf0ba' : '#ffffff',
                      textAlign: 'left',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '0.82rem', color: isSelected ? '#2e5b32' : '#191d17' }}>
                      {p.name}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: '#2e5b32', fontWeight: 600, marginTop: 2 }}>
                      {p.lengthCm} Ã— {p.depthCm} cm
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Custom Input Form */}
          <div
            style={{
              background: '#f8f9f5',
              border: '1px solid #e2e5dc',
              borderRadius: 10,
              padding: 14,
              marginBottom: 16,
            }}
          >
            <label
              style={{
                display: 'block',
                fontSize: '0.75rem',
                fontWeight: 700,
                color: '#2e5b32',
                marginBottom: 10,
                textTransform: 'uppercase',
                letterSpacing: '0.3px',
              }}
            >
              Kustomisasi Ukuran (cm):
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#525c48', marginBottom: 4 }}>
                  Panjang (X)
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    type="number"
                    min="10"
                    max="500"
                    value={lengthCm}
                    onChange={(e) => setLengthCm(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '6px 26px 6px 8px',
                      borderRadius: 6,
                      border: '1px solid #c5cdbb',
                      fontWeight: 700,
                      fontSize: '0.9rem',
                    }}
                  />
                  <span style={{ position: 'absolute', right: 6, top: 7, fontSize: '0.72rem', color: '#737b6c', fontWeight: 600 }}>
                    cm
                  </span>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#525c48', marginBottom: 4 }}>
                  Lebar (Y)
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    type="number"
                    min="10"
                    max="500"
                    value={depthCm}
                    onChange={(e) => setDepthCm(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '6px 26px 6px 8px',
                      borderRadius: 6,
                      border: '1px solid #c5cdbb',
                      fontWeight: 700,
                      fontSize: '0.9rem',
                    }}
                  />
                  <span style={{ position: 'absolute', right: 6, top: 7, fontSize: '0.72rem', color: '#737b6c', fontWeight: 600 }}>
                    cm
                  </span>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#525c48', marginBottom: 4 }}>
                  Tinggi (Z)
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    type="number"
                    min="5"
                    max="500"
                    value={heightCm}
                    onChange={(e) => setHeightCm(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '6px 26px 6px 8px',
                      borderRadius: 6,
                      border: '1px solid #c5cdbb',
                      fontWeight: 700,
                      fontSize: '0.9rem',
                    }}
                  />
                  <span style={{ position: 'absolute', right: 6, top: 7, fontSize: '0.72rem', color: '#737b6c', fontWeight: 600 }}>
                    cm
                  </span>
                </div>
              </div>
            </div>

            <div style={{ marginTop: 10 }}>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#525c48', marginBottom: 4 }}>
                Beban Maksimal per Slot (Opsional)
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type="number"
                  min="0.1"
                  step="0.1"
                  value={maxWeightKg}
                  onChange={(e) => setMaxWeightKg(e.target.value)}
                  placeholder="Kosong = tidak dibatasi"
                  style={{
                    width: '100%',
                    padding: '6px 32px 6px 8px',
                    borderRadius: 6,
                    border: '1px solid #c5cdbb',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                  }}
                />
                <span style={{ position: 'absolute', right: 8, top: 7, fontSize: '0.72rem', color: '#737b6c', fontWeight: 600 }}>
                  kg
                </span>
              </div>
            </div>

            {error && (
              <div style={{ color: '#dc2626', fontSize: '0.78rem', fontWeight: 600, marginTop: 8 }}>
                {error}
              </div>
            )}
          </div>

        </div>

        {/* Drawer Footer */}
        <div
          style={{
            padding: '1rem 1.25rem',
            borderTop: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
            background: '#fafaf9',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            className="btn-layout-control"
            style={{ padding: '8px 16px' }}
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className="btn-layout-control btn-layout-primary"
            style={{
              padding: '8px 18px',
              backgroundColor: '#449e8a',
              color: '#ffffff',
              fontWeight: 700,
            }}
          >
            ✓ Simpan & Terapkan Slot
          </button>
        </div>
      </div>
  );
}

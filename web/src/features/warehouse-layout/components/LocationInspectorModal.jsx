/**
 * Location Inspector Modal Dialog
 * Detailed inspector for a single storage location:
 * - General Info & Coordinates
 * - Physical Usable Dimensions & Weight Capacity
 * - Inventory Status (Strict AC-20: Disconnected state without dummy data)
 * - Operational Status Control (ACTIVE, BLOCKED, MAINTENANCE, RETIRED)
 */

import React, { useState, useEffect, useCallback } from 'react';
import LayoutQrCode from './LayoutQrCode.jsx';
import { useI18n } from '../../../i18n/I18nContext.jsx';

import {
  LAYOUT_API_BASE_URL as API_BASE_URL,
  getLayoutAuthToken as getAuthToken,
} from '../utils/layoutApi.js';

export default function LocationInspectorModal({
  isOpen,
  locationId,
  rackInfo = null,
  offsetRight = 0,
  onClose,
  onStatusUpdated,
  onHeightChange
}) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState('general');
  const getMaxPanelHeight = useCallback(() => {
    if (typeof window === 'undefined') return 240;
    return Math.max(120, Math.floor(window.innerHeight * 0.30));
  }, []);
  const [panelHeight, setPanelHeight] = useState(() => Math.min(210, getMaxPanelHeight()));
  const [leftOffset, setLeftOffset] = useState(72);
  const [measuredRightOffset, setMeasuredRightOffset] = useState(0);

  const measureRightDrawer = useCallback(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return 0;
    const drawers = Array.from(document.querySelectorAll('.location-directory-drawer'));
    let maxW = 0;
    for (const el of drawers) {
      if (el.getAttribute('aria-hidden') === 'true') continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.left < window.innerWidth - 2) {
        maxW = Math.max(maxW, Math.round(rect.width));
      }
    }
    return maxW || (offsetRight || 0);
  }, [offsetRight]);

  useEffect(() => {
    if (isOpen) {
      setLeftOffset(72);
      setPanelHeight((prev) => Math.min(prev, getMaxPanelHeight()));
      window.dispatchEvent(new CustomEvent('susuno:collapse-sidebar'));
    } else {
      setPanelHeight(Math.min(210, getMaxPanelHeight()));
    }
  }, [isOpen, getMaxPanelHeight]);

  useEffect(() => {
    if (isOpen && onHeightChange) {
      onHeightChange(panelHeight);
    }
  }, [isOpen, panelHeight, onHeightChange]);

  useEffect(() => {
    const onToggle = (e) => {
      setLeftOffset(e.detail?.collapsed ? 72 : 224);
    };
    window.addEventListener('susuno:sidebar-toggle', onToggle);
    return () => window.removeEventListener('susuno:sidebar-toggle', onToggle);
  }, []);

  useEffect(() => {
    if (!isOpen || offsetRight <= 0 || typeof document === 'undefined') {
      setMeasuredRightOffset(0);
      return undefined;
    }

    const updateOffsets = () => {
      setMeasuredRightOffset(measureRightDrawer());
      setPanelHeight((prev) => Math.min(prev, getMaxPanelHeight()));
    };

    updateOffsets();

    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateOffsets);
      const drawers = document.querySelectorAll('.location-directory-drawer');
      drawers.forEach((el) => ro.observe(el));
    }

    window.addEventListener('resize', updateOffsets);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', updateOffsets);
    };
  }, [isOpen, offsetRight, measureRightDrawer, getMaxPanelHeight]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [locationData, setLocationData] = useState(null);
  const [rackInventory, setRackInventory] = useState(null);
  const [rackLoading, setRackLoading] = useState(false);
  const [rackError, setRackError] = useState(null);

  // Status update form states
  const [targetStatus, setTargetStatus] = useState('');
  const [statusReason, setStatusReason] = useState('');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [statusError, setStatusError] = useState(null);
  const [statusSuccess, setStatusSuccess] = useState(null);

  // Load location detail when modal opens or locationId changes
  const loadLocationDetail = useCallback(async (id) => {
    if (!id) return;
    setLoading(true);
    setError(null);
    setStatusError(null);
    setStatusSuccess(null);
    try {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE_URL}/warehouse-layout/locations/${encodeURIComponent(id)}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json'
        }
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Gagal mengambil detail lokasi.');
      }
      setLocationData(data.data);
      setTargetStatus(data.data.manual_status);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRackInventory = useCallback(async (rack) => {
    if (!rack) return;
    setRackLoading(true);
    setRackError(null);
    try {
      const token = getAuthToken();
      const numericId = Number(rack.id);
      const rackCode = String(rack.rackCode || '').trim();
      const query = rackCode ? `?rackCode=${encodeURIComponent(rackCode)}` : '';
      const url = Number.isFinite(numericId) && numericId > 0
        ? `${API_BASE_URL}/warehouse-layout/racks/${numericId}/inventory${query}`
        : `${API_BASE_URL}/warehouse-layout/racks/by-code/inventory${query}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Gagal memuat data barang rak.');
      setRackInventory(data.data || { total_items: 0, total_units: 0, items: [] });
    } catch (err) {
      setRackError(err.message);
      setRackInventory(null);
    } finally {
      setRackLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && locationId) {
      setRackInventory(null);
      setRackError(null);
      loadLocationDetail(locationId);
      setActiveTab('general');
    } else if (isOpen && rackInfo) {
      setLocationData(null);
      setError(null);
      loadRackInventory(rackInfo);
    } else {
      setLocationData(null);
      setError(null);
      setRackInventory(null);
      setRackError(null);
      setStatusError(null);
      setStatusSuccess(null);
    }
  }, [isOpen, locationId, rackInfo, loadLocationDetail, loadRackInventory]);

  // Handle manual status update (AC-16 RBAC)
  const handleUpdateStatus = async (e) => {
    e.preventDefault();
    if (!targetStatus || !locationId) return;

    setIsUpdatingStatus(true);
    setStatusError(null);
    setStatusSuccess(null);

    try {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE_URL}/warehouse-layout/locations/${encodeURIComponent(locationId)}/manual-status`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          manual_status: targetStatus,
          reason: statusReason
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Gagal mengubah status lokasi.');
      }

      setStatusSuccess(`Status berhasil diubah menjadi ${data.data.manual_status}.`);
      setLocationData((prev) => ({
        ...prev,
        ...data.data
      }));

      if (onStatusUpdated) {
        onStatusUpdated(data.data);
      }
    } catch (err) {
      setStatusError(err.message);
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  if (!isOpen) return null;

  const loc = locationData;

  const getStatusBadge = (status) => {
    switch (status) {
      case 'ACTIVE':
        return { label: 'Aktif', color: '#2e5b32', bg: '#bcf0ba', border: '#bcf0ba' };
      case 'BLOCKED':
        return { label: 'Terblokir', color: '#dc2626', bg: '#fef2f2', border: '#fef2f2' };
      case 'MAINTENANCE':
        return { label: 'Pemeliharaan', color: '#d97706', bg: '#fef3c7', border: '#fde68a' };
      case 'RETIRED':
        return { label: 'Dipensiunkan', color: '#64748b', bg: '#f1f5f9', border: '#e2e8f0' };
      default:
        return { label: status, color: '#475569', bg: '#f8fafc', border: '#cbd5e1' };
    }
  };

  const statusBadge = loc ? getStatusBadge(loc.manual_status) : null;

  const rightOffset = offsetRight > 0 ? Math.max(offsetRight, measuredRightOffset) : 0;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'flex-start',
        backgroundColor: 'transparent',
        pointerEvents: 'none',
      }}
    >
      <style>{`
        @keyframes susunoSlideUp {
          from { transform: translateY(100%); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
      `}</style>
      <div
        className="location-inspector-modal"
        style={{
          marginLeft: `${leftOffset}px`,
          width: `calc(100% - ${leftOffset + rightOffset}px)`,
          transition: 'width 0.2s cubic-bezier(0.16, 1, 0.3, 1), margin-left 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
          willChange: 'transform, opacity',
          boxSizing: 'border-box',
          height: `${panelHeight}px`,
          maxHeight: '30vh',
          minHeight: '120px',
          position: 'relative',
          backgroundColor: '#ffffff',
          borderTop: '2px solid #cbd5e1',
          boxShadow: '0 -8px 28px rgba(15, 23, 42, 0.16)',
          display: 'flex',
          flexDirection: 'row',
          overflowX: 'auto',
          pointerEvents: 'auto',
          animation: 'susunoSlideUp 0.28s cubic-bezier(0.22, 1, 0.36, 1) both',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top-edge drag resize handle (maks 30% tinggi layar) */}
        <div
          title="Geser atas/bawah untuk memperpanjang atau memperpendek panel (maks 30% layar)"
          onMouseDown={(e) => {
            e.preventDefault();
            const startY = e.clientY;
            const startH = panelHeight;
            const maxH = getMaxPanelHeight();
            const onMove = (ev) => {
              const nextH = Math.max(120, Math.min(maxH, startH + (startY - ev.clientY)));
              setPanelHeight(nextH);
            };
            const onUp = () => {
              window.removeEventListener('mousemove', onMove);
              window.removeEventListener('mouseup', onUp);
            };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
          }}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: '10px',
            cursor: 'ns-resize',
            zIndex: 20,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <span
            style={{
              width: '44px',
              height: '4px',
              borderRadius: '999px',
              backgroundColor: '#cbd5e1',
            }}
          />
        </div>
        {/* Kolom Kiri Statis: Info Lokasi + QR Code */}
        <div
          style={{
            width: '215px',
            flexShrink: 0,
            borderRight: '1px solid #e5e7eb',
            background: '#fafaf9',
            padding: '0.75rem 0.9rem',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            textAlign: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'center' }}>
            <h2 style={{ margin: 0, fontSize: '0.95rem', color: '#191d17', fontWeight: 800 }}>
              {rackInfo && !locationId ? `Rak ${rackInfo.rackCode}` : t('layout.locationInspector')}
            </h2>
          </div>
          {(loc?.location_code || (rackInfo && !locationId && rackInfo.rackCode)) && (
            <>
              <div style={{ padding: '6px', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#ffffff' }}>
                <LayoutQrCode code={loc?.location_code || rackInfo.rackCode} size={92} />
              </div>
              <div style={{ fontFamily: 'monospace', fontSize: '0.74rem', color: '#2e5b32', fontWeight: 700, wordBreak: 'break-all' }}>
                {loc?.location_code || `Kode Rak: ${rackInfo.rackCode}`}
              </div>
            </>
          )}
        </div>

        {/* Kolom Kanan: Tab Navigasi + Detail + Footer */}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {/* Tab Navigation + Close */}
          <div className="inspector-tabs-nav" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #e5e7eb', background: '#fafaf9', padding: '0 0.75rem' }}>
            {rackInfo && !locationId ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '0.55rem 0.25rem', fontSize: '0.8rem', fontWeight: 700, color: '#2e5b32' }}>
                <span>DATA BARANG KESELURUHAN RAK</span>
                <span style={{ fontSize: '0.72rem', color: '#525c48', background: '#f1f5f9', padding: '2px 8px', borderRadius: '999px' }}>
                  {rackInfo.isVertical ? 'Vertikal' : 'Horizontal'}
                </span>
              </div>
            ) : (
              <div style={{ display: 'flex', overflowX: 'auto' }}>
                {[
                  { id: 'general', label: t('layout.tabGeneral') },
                  { id: 'physical', label: t('layout.tabPhysical') },
                  { id: 'inventory', label: t('layout.tabInventory') },
                  { id: 'status', label: t('layout.tabStatus') }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    className={`inspector-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
                    onClick={() => setActiveTab(tab.id)}
                    style={{
                      padding: '0.55rem 0.85rem',
                      border: 'none',
                      background: 'transparent',
                      fontWeight: activeTab === tab.id ? 700 : 500,
                      color: activeTab === tab.id ? '#449e8a' : '#64748b',
                      borderBottom: activeTab === tab.id ? '2px solid #449e8a' : '2px solid transparent',
                      cursor: 'pointer',
                      fontSize: '0.8rem',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
            <button className="btn-modal-close" onClick={onClose} title="Tutup Dialog" style={{ flexShrink: 0 }}>
              ✕
            </button>
          </div>

          {/* Modal Body */}
          <div className="layout-modal-body" style={{ flex: 1, overflowY: 'auto', padding: '0.75rem 1rem' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
          {rackInfo && !locationId ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}>
                <div className="hud-3d-slot-meta">
                  <span>Jenis Barang</span>
                  <strong>{rackLoading ? '...' : `${rackInventory?.total_items ?? 0} SKU`}</strong>
                </div>
                <div className="hud-3d-slot-meta">
                  <span>Total Stok</span>
                  <strong>{rackLoading ? '...' : `${rackInventory?.total_units ?? 0} unit`}</strong>
                </div>
                <div className="hud-3d-slot-meta">
                  <span>Struktur Rak</span>
                  <strong>{rackInfo.bayCount} Bay / {rackInfo.levelCount} Lvl</strong>
                </div>
                <div className="hud-3d-slot-meta">
                  <span>Total Slot</span>
                  <strong>{(rackInfo.bayCount || 0) * (rackInfo.levelCount || 0) * (rackInfo.positionsPerBay || 1)} Slot</strong>
                </div>
              </div>

              {rackLoading ? (
                <div style={{ fontSize: '0.8rem', color: '#737b6c' }}>Memuat data barang di Rak {rackInfo.rackCode}...</div>
              ) : rackError ? (
                <div style={{ fontSize: '0.8rem', color: '#991b1b', background: '#fdecec', padding: '8px 10px', borderRadius: '6px' }}>
                  {rackError}
                </div>
              ) : !rackInventory?.items?.length ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', fontSize: '0.8rem', color: '#525c48', background: '#f8f9f5', border: '1px dashed #dfe4d9', borderRadius: '8px', padding: '8px 12px' }}>
                  <span>Belum ada barang yang tercatat di Rak {rackInfo.rackCode}.</span>
                  <button type="button" className="btn-3d-tool" onClick={() => loadRackInventory(rackInfo)}>
                    Muat Ulang
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {rackInventory.items.map((item) => (
                    <div key={`${item.product_id}-${item.slot_code}`} className="hud-3d-rack-item">
                      <div className="hud-3d-rack-item-main">
                        <div className="hud-3d-rack-item-name">{item.name}</div>
                        <div className="hud-3d-rack-item-sub">SKU: {item.sku || '-'} • Slot: {item.slot_code || '-'}</div>
                      </div>
                      <div className="hud-3d-rack-item-qty">{item.stock_quantity} {item.unit || 'pcs'}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
          {loading && (
            <div style={{ padding: '2rem', textAlign: 'center', color: '#737b6c' }}>
              <div className="loading-spinner" style={{ margin: '0 auto 0.75rem' }} />
              Memuat data inspeksi lokasi...
            </div>
          )}

          {error && (
            <div className="alert-banner alert-danger" style={{ padding: '0.75rem 1rem', marginBottom: '1rem', background: '#fef2f2', border: '1px solid #fef2f2', borderRadius: '8px', color: '#dc2626' }}>
              <strong>Gagal Memuat:</strong> {error}
            </div>
          )}

          {!loading && !error && loc && (
            <>
              {/* TAB 1: UMUM & KOORDINAT */}
              {activeTab === 'general' && (
                <div className="inspector-section">
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
                    <div className="inspector-info-card" style={{ background: '#f8f9f5', padding: '0.75rem', borderRadius: '8px', border: '1px solid #e9ece4' }}>
                      <div style={{ fontSize: '0.75rem', color: '#737b6c' }}>Gudang</div>
                      <div style={{ fontWeight: 600, color: '#191d17', fontSize: '0.9rem' }}>{loc.warehouse_name} ({loc.warehouse_code})</div>
                    </div>
                    <div className="inspector-info-card" style={{ background: '#f8f9f5', padding: '0.75rem', borderRadius: '8px', border: '1px solid #e9ece4' }}>
                      <div style={{ fontSize: '0.75rem', color: '#737b6c' }}>Zona</div>
                      <div style={{ fontWeight: 600, color: '#191d17', fontSize: '0.9rem' }}>
                        {loc.zone_name ? `${loc.zone_name} (${loc.zone_code})` : '-'}
                      </div>
                    </div>
                    <div className="inspector-info-card" style={{ background: '#f8f9f5', padding: '0.75rem', borderRadius: '8px', border: '1px solid #e9ece4' }}>
                      <div style={{ fontSize: '0.75rem', color: '#737b6c' }}>Lorong Utama (Aisle)</div>
                      <div style={{ fontWeight: 600, color: '#191d17', fontSize: '0.9rem' }}>
                        {loc.primary_aisle_code ? `Lorong ${loc.primary_aisle_code}` : 'Tidak terhubung lorong'}
                      </div>
                    </div>
                    <div className="inspector-info-card" style={{ background: '#f8f9f5', padding: '0.75rem', borderRadius: '8px', border: '1px solid #e9ece4' }}>
                      <div style={{ fontSize: '0.75rem', color: '#737b6c' }}>Kode Rak</div>
                      <div style={{ fontWeight: 600, color: '#191d17', fontSize: '0.9rem' }}>{loc.rack_code}</div>
                    </div>
                  </div>

                  <div style={{ background: '#f8f9f5', padding: '0.85rem', borderRadius: '8px', border: '1px solid #e9ece4', marginBottom: '1rem' }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#2e5b32', marginBottom: '0.5rem' }}>
                      Matriks Kompartemen Rak
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem', textAlign: 'center' }}>
                      <div style={{ background: '#ffffff', padding: '0.5rem', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Kolom Bay</div>
                        <div style={{ fontWeight: 700, fontSize: '1rem', color: '#1e293b' }}>#{loc.bay_number}</div>
                      </div>
                      <div style={{ background: '#ffffff', padding: '0.5rem', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Tingkat Level</div>
                        <div style={{ fontWeight: 700, fontSize: '1rem', color: '#1e293b' }}>#{loc.level_number}</div>
                      </div>
                      <div style={{ background: '#ffffff', padding: '0.5rem', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Slot Posisi</div>
                        <div style={{ fontWeight: 700, fontSize: '1rem', color: '#2e5b32' }}>#{loc.position_number}</div>
                      </div>
                    </div>
                  </div>
                  {loc.retired_at && (
                    <div style={{ marginTop: '0.75rem', fontSize: '0.75rem', color: '#dc2626' }}>
                      <strong>Dipensiunkan Pada:</strong> {new Date(loc.retired_at).toLocaleString('id-ID')}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: FISIK & KAPASITAS */}
              {activeTab === 'physical' && (
                <div className="inspector-section">
                  <div style={{ background: '#f8f9f5', padding: '0.85rem', borderRadius: '8px', border: '1px solid #e9ece4', marginBottom: '1rem' }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#2e5b32', marginBottom: '0.5rem' }}>
                      Dimensi Fisik Bersih (Usable Space)
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem', textAlign: 'center' }}>
                      <div style={{ background: '#ffffff', padding: '0.5rem', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Lebar (Width)</div>
                        <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#1e293b' }}>{loc.usable_width_mm} mm</div>
                      </div>
                      <div style={{ background: '#ffffff', padding: '0.5rem', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Kedalaman (Depth)</div>
                        <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#1e293b' }}>{loc.usable_depth_mm} mm</div>
                      </div>
                      <div style={{ background: '#ffffff', padding: '0.5rem', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Tinggi (Clear Height)</div>
                        <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#1e293b' }}>{loc.usable_height_mm} mm</div>
                      </div>
                    </div>
                  </div>

                  <div style={{ background: '#f8f9f5', padding: '0.85rem', borderRadius: '8px', border: '1px solid #e9ece4', marginBottom: '1rem' }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#2e5b32', marginBottom: '0.5rem' }}>
                      Batas Beban & Kubikasi
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                      <div style={{ background: '#ffffff', padding: '0.65rem', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Beban Maksimal</div>
                        <div style={{ fontWeight: 700, fontSize: '1.05rem', color: '#047857' }}>
                          {loc.max_weight_kg ? `${loc.max_weight_kg} kg` : 'Tidak dibatasi'}
                        </div>
                      </div>
                      <div style={{ background: '#ffffff', padding: '0.65rem', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Kubikasi Maksimal</div>
                        <div style={{ fontWeight: 700, fontSize: '1.05rem', color: '#047857' }}>
                          {loc.max_volume_m3 ? `${loc.max_volume_m3} m³` : 'Tidak dibatasi'}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div style={{ textAlign: 'center', padding: '1rem', background: '#f8fafc', borderRadius: '8px', border: '1px dashed #cbd5e1' }}>
                    <div style={{ fontSize: '0.75rem', color: '#64748b', marginBottom: '0.35rem' }}>Label Identifikasi Fisik</div>
                    <div style={{ fontFamily: 'monospace', fontSize: '1.1rem', letterSpacing: '2px', fontWeight: 700, color: '#1e293b' }}>
                      ║▌║ {loc.location_code} ║▌║
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: INVENTORI & STOK AKTUAL */}
              {activeTab === 'inventory' && (
                <div className="inspector-section">
                  {loc.inventory?.connected ? (
                    <div>
                      {/* Status Header Banner */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '0.75rem 1rem',
                          background: '#f8f9f5',
                          borderRadius: '8px',
                          border: '1px solid #e9ece4',
                          marginBottom: '1rem',
                          flexWrap: 'wrap',
                          gap: '0.5rem'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <div>
                            <div style={{ fontWeight: 600, fontSize: '0.85rem', color: '#191d17' }}>
                              Status Sinkronisasi Inventori
                            </div>
                            <div style={{ fontSize: '0.75rem', color: '#2e5b32', fontWeight: 500 }}>
                              ● Terhubung Langsung ke Basis Data Stok
                            </div>
                          </div>
                        </div>

                        {/* Occupancy Badge */}
                        <div>
                          {(() => {
                            const occ = loc.inventory.occupancy_status;
                            if (occ === 'OVERLOAD') {
                              return (
                                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#dc2626', background: '#fef2f2', border: '1px solid #fef2f2', padding: '3px 10px', borderRadius: '12px' }}>
                                  Overload ({loc.inventory.weight_utilization_pct}%)
                                </span>
                              );
                            } else if (occ === 'FULL') {
                              return (
                                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#d97706', background: '#fef3c7', border: '1px solid #fde68a', padding: '3px 10px', borderRadius: '12px' }}>
                                  Penuh ({loc.inventory.weight_utilization_pct}%)
                                </span>
                              );
                            } else if (occ === 'OCCUPIED') {
                              return (
                                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#ffffff', background: '#334155', border: '1px solid #1e293b', padding: '3px 10px', borderRadius: '12px' }}>
                                  Terisi ({loc.inventory.weight_utilization_pct || 0}%)
                                </span>
                              );
                            }
                            return (
                              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b', background: '#f1f5f9', border: '1px solid #e2e8f0', padding: '3px 10px', borderRadius: '12px' }}>
                                Kosong (0%)
                              </span>
                            );
                          })()}
                        </div>
                      </div>

                      {/* Metrik Cards */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem', marginBottom: '1rem' }}>
                        <div style={{ background: '#ffffff', padding: '0.75rem', borderRadius: '8px', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                          <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Total SKU</div>
                          <div style={{ fontWeight: 700, fontSize: '1.15rem', color: '#1e293b', marginTop: '2px' }}>
                            {loc.inventory.total_items || 0}
                          </div>
                          <div style={{ fontSize: '0.7rem', color: '#2e5b32', fontWeight: 500 }}>
                            {loc.inventory.total_units || 0} unit fisik
                          </div>
                        </div>

                        <div style={{ background: '#ffffff', padding: '0.75rem', borderRadius: '8px', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                          <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Beban Aktual</div>
                          <div style={{ fontWeight: 700, fontSize: '1.15rem', color: '#1e293b', marginTop: '2px' }}>
                            {loc.inventory.current_weight_kg || '0.00'} kg
                          </div>
                          <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                            Maks: {loc.max_weight_kg ? `${loc.max_weight_kg} kg` : '∞'}
                          </div>
                        </div>

                        <div style={{ background: '#ffffff', padding: '0.75rem', borderRadius: '8px', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                          <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Utilisasi Beban</div>
                          <div style={{ fontWeight: 700, fontSize: '1.15rem', color: loc.inventory.weight_utilization_pct > 100 ? '#dc2626' : '#449e8a', marginTop: '2px' }}>
                            {loc.inventory.weight_utilization_pct || 0}%
                          </div>
                          {/* Mini Progress Bar */}
                          <div style={{ width: '100%', background: '#e2e8f0', height: '4px', borderRadius: '2px', marginTop: '6px', overflow: 'hidden' }}>
                            <div
                              style={{
                                width: `${Math.min(100, loc.inventory.weight_utilization_pct || 0)}%`,
                                height: '100%',
                                background: loc.inventory.weight_utilization_pct > 100 ? '#dc2626' : loc.inventory.weight_utilization_pct >= 90 ? '#d97706' : '#449e8a'
                              }}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Items List or Empty State */}
                      {loc.inventory.items && loc.inventory.items.length > 0 ? (
                        <div>
                          <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#2e5b32', marginBottom: '0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span>Daftar SKU Tersimpan:</span>
                            <span style={{ fontSize: '0.75rem', color: '#737b6c', fontWeight: 'normal' }}>
                              {loc.inventory.items.length} jenis produk
                            </span>
                          </div>

                          <div style={{ border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', textAlign: 'left' }}>
                              <thead>
                                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                                  <th style={{ padding: '0.5rem 0.75rem' }}>SKU & Produk</th>
                                  <th style={{ padding: '0.5rem 0.75rem' }}>Kategori</th>
                                  <th style={{ padding: '0.5rem 0.75rem', textAlign: 'right' }}>Stok</th>
                                  <th style={{ padding: '0.5rem 0.75rem', textAlign: 'right' }}>Beban</th>
                                  <th style={{ padding: '0.5rem 0.75rem' }}>Aktivitas Terakhir</th>
                                </tr>
                              </thead>
                              <tbody>
                                {loc.inventory.items.map((item) => (
                                  <tr key={item.product_id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                    <td style={{ padding: '0.6rem 0.75rem' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                        {item.image_url ? (
                                          <img
                                            src={item.image_url}
                                            alt={item.name}
                                            style={{ width: '28px', height: '28px', objectFit: 'cover', borderRadius: '4px', border: '1px solid #e2e8f0' }}
                                          />
                                        ) : (
                                          <div style={{ width: '28px', height: '28px', borderRadius: '4px', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.58rem', fontWeight: 700, color: '#64748b', fontFamily: 'monospace' }}>
                                            SKU
                                          </div>
                                        )}
                                        <div>
                                          <div style={{ fontWeight: 600, color: '#1e293b' }}>{item.name}</div>
                                          <div style={{ fontFamily: 'monospace', fontSize: '0.7rem', color: '#2e5b32' }}>
                                            ║▌║ {item.sku}
                                          </div>
                                        </div>
                                      </div>
                                    </td>
                                    <td style={{ padding: '0.6rem 0.75rem', color: '#64748b' }}>
                                      {item.category_name}
                                    </td>
                                    <td style={{ padding: '0.6rem 0.75rem', textAlign: 'right' }}>
                                      <span style={{ fontWeight: 700, color: '#047857' }}>
                                        {item.stock_quantity}
                                      </span>{' '}
                                      <span style={{ fontSize: '0.7rem', color: '#64748b' }}>{item.unit}</span>
                                    </td>
                                    <td style={{ padding: '0.6rem 0.75rem', textAlign: 'right', fontWeight: 600, color: '#334155' }}>
                                      {item.total_weight_kg} kg
                                    </td>
                                    <td style={{ padding: '0.6rem 0.75rem', fontSize: '0.75rem', color: '#64748b' }}>
                                      {item.last_activity_at ? (
                                        <div>
                                          <span
                                            style={{
                                              padding: '1px 6px',
                                              borderRadius: '4px',
                                              fontSize: '0.65rem',
                                              fontWeight: 600,
                                              background: item.last_activity_type === 'in' ? '#bcf0ba' : '#fef2f2',
                                              color: item.last_activity_type === 'in' ? '#047857' : '#dc2626',
                                              marginRight: '4px'
                                            }}
                                          >
                                            {item.last_activity_type === 'in' ? 'IN' : 'OUT'}
                                          </span>
                                          {new Date(item.last_activity_at).toLocaleDateString('id-ID', {
                                            day: 'numeric',
                                            month: 'short',
                                            year: 'numeric'
                                          })}
                                        </div>
                                      ) : (
                                        '-'
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ) : (
                        <div style={{ textAlign: 'center', padding: '1.75rem 1rem', background: '#f8fafc', borderRadius: '8px', border: '1px dashed #cbd5e1' }}>
                          <div style={{ fontWeight: 600, color: '#1e293b', fontSize: '0.95rem', marginBottom: '0.25rem' }}>
                            Lokasi Ini Masih Kosong
                          </div>
                          <p style={{ margin: '0 auto 0.75rem auto', maxWidth: '380px', color: '#64748b', fontSize: '0.8rem', lineHeight: 1.5 }}>
                            Belum ada produk atau stok SKU yang dialokasikan pada kompartemen lokasi ini.
                          </p>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', background: '#bcf0ba', border: '1px solid #bcf0ba', borderRadius: '6px', padding: '0.4rem 0.8rem', fontSize: '0.75rem', color: '#047857' }}>
                            Alokasikan barang melalui menu Putaway / Penerimaan Barang Inbound.
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    /* Fallback bila modul terputus */
                    <div style={{ textAlign: 'center', padding: '1.5rem 1rem' }}>
                      <h4 style={{ margin: '0 0 0.5rem 0', color: '#191d17', fontSize: '1.1rem' }}>
                        Belum Terhubung ke Inventori
                      </h4>
                      <p style={{ margin: '0 auto 1.5rem auto', maxWidth: '440px', color: '#737b6c', fontSize: '0.85rem', lineHeight: 1.5 }}>
                        {loc.inventory?.message || 'Modul sedang memuat koneksi ke sistem inventori.'}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: KONTROL STATUS OPERASIONAL */}
              {activeTab === 'status' && (
                <div className="inspector-section">
                  <form onSubmit={handleUpdateStatus}>
                    <div style={{ marginBottom: '1rem' }}>
                      <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#191d17', marginBottom: '0.5rem' }}>
                        Pilih Status Operasional Lokasi:
                      </label>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.5rem' }}>
                        {[
                          { id: 'ACTIVE', label: 'ACTIVE (Siap Pakai)', desc: 'Lokasi normal dapat dialokasikan barang' },
                          { id: 'BLOCKED', label: 'BLOCKED (Diblokir)', desc: 'Dilarang alokasi barang / bermasalah' },
                          { id: 'MAINTENANCE', label: 'MAINTENANCE (Servis)', desc: 'Sedang diperbaiki atau inspeksi rel' },
                          { id: 'RETIRED', label: 'RETIRED (Pensiun)', desc: 'Dinonaktifkan permanen dari operasi' }
                        ].map((st) => (
                          <div
                            key={st.id}
                            onClick={() => setTargetStatus(st.id)}
                            style={{
                              padding: '0.65rem',
                              borderRadius: '6px',
                              border: targetStatus === st.id ? '2px solid #449e8a' : '1px solid #e2e8f0',
                              background: targetStatus === st.id ? '#bcf0ba' : '#ffffff',
                              cursor: 'pointer'
                            }}
                          >
                            <div style={{ fontWeight: 600, fontSize: '0.85rem', color: '#1e293b' }}>{st.label}</div>
                            <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '2px' }}>{st.desc}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div style={{ marginBottom: '1rem' }}>
                      <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#191d17', marginBottom: '0.35rem' }}>
                        Alasan / Catatan Perubahan (Audit Log):
                      </label>
                      <textarea
                        className="form-control"
                        rows="2"
                        value={statusReason}
                        onChange={(e) => setStatusReason(e.target.value)}
                        placeholder="Contoh: Pallet rusak, sedang perbaikan rel, atau audit rutin..."
                        style={{ width: '100%', fontSize: '0.85rem', padding: '0.5rem', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                      />
                    </div>

                    {statusError && (
                      <div style={{ padding: '0.5rem 0.75rem', marginBottom: '0.75rem', background: '#fef2f2', border: '1px solid #fef2f2', borderRadius: '6px', color: '#dc2626', fontSize: '0.8rem' }}>
                        {statusError}
                      </div>
                    )}

                    {statusSuccess && (
                      <div style={{ padding: '0.5rem 0.75rem', marginBottom: '0.75rem', background: '#bcf0ba', border: '1px solid #bcf0ba', borderRadius: '6px', color: '#2e5b32', fontSize: '0.8rem' }}>
                        {statusSuccess}
                      </div>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                      <button
                        type="submit"
                        className="btn-layout-control btn-layout-primary"
                        disabled={isUpdatingStatus || targetStatus === loc.manual_status}
                        style={{ padding: '0.5rem 1.25rem', fontSize: '0.85rem' }}
                      >
                        {isUpdatingStatus ? 'Menyimpan...' : 'Simpan Perubahan Status'}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </>
          )}
            </>
          )}
        </div>
        </div>

        </div>
      </div>
    </div>
  );
}

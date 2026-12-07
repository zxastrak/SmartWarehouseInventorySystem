/**
 * Location Directory Drawer Component
 * High-performance Keyset Pagination Directory & Rack Management Drawer
 * Features:
 * - Dual-Tab Architecture:
 *   1. Direktori & Manajemen Tiap Rak (Kode/Nama, Warna Presets, Dimensi, Bay & Level, Aksi Spasial)
 *   2. Direktori Lokasi / Kompartemen (Keyset Cursor Pagination O(log N) skala 100.000 lokasi)
 * - Real-time Overview Statistics Banner
 * - Search with 250ms Debounce and AbortController request cancellation
 * - Status Filter Chips (All, Active, Blocked, Maintenance, Retired)
 * - Row Inspection & Spasial Navigation
 * - Standard SUSUNO Industrial Forest & Clean Ergonomic Design
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useI18n } from '../../../i18n/I18nContext.jsx';
import {
  DEFAULT_RACK_NAMING_FORMAT,
  normalizeRackNamingFormat,
  formatRackCodeByIndex,
  generateRackRenamePlan,
  getRackColumnsAndSlots,
} from '../utils/rackNaming.js';
import LayoutQrCode from './LayoutQrCode.jsx';
import { downloadQrLabelPng } from '../utils/qrLabel.js';

import {
  LAYOUT_API_BASE_URL as API_BASE_URL,
  getLayoutAuthToken as getAuthToken,
} from '../utils/layoutApi.js';

const COLOR_PRESETS = [
  { hex: '#2e5b32', name: 'Olive Green (Standar)' },
  { hex: '#2563eb', name: 'Royal Blue (Fast-Moving)' },
  { hex: '#d97706', name: 'Amber Orange (Buffer)' },
  { hex: '#7c3aed', name: 'Indigo Purple (Promo)' },
  { hex: '#dc2626', name: 'Crimson Red (Fragile/Hazmat)' },
  { hex: '#449e8a', name: 'Emerald (Makanan/Segar)' },
  { hex: '#0891b2', name: 'Cyan (Alkes/Farmasi)' },
  { hex: '#475569', name: 'Slate Gray (Bahan Baku)' },
];

export function getStatusBadge(status) {
  switch (status) {
    case 'ACTIVE':
      return { label: 'Aktif', color: '#047857', bg: '#bcf0ba', border: '#bcf0ba' };
    case 'BLOCKED':
      return { label: 'Terblokir', color: '#dc2626', bg: '#fef2f2', border: '#fef2f2' };
    case 'MAINTENANCE':
      return { label: 'Servis', color: '#d97706', bg: '#fef3c7', border: '#fde68a' };
    case 'RETIRED':
      return { label: 'Retired', color: '#64748b', bg: '#f1f5f9', border: '#e2e8f0' };
    default:
      return { label: status || 'UNKNOWN', color: '#475569', bg: '#f8fafc', border: '#cbd5e1' };
  }
}

export function formatBarcodeBadge(code) {
  return `║▌║ ${code} ║▌║`;
}

export default function LocationDirectoryDrawer({
  isOpen,
  warehouseId,
  racks = [],
  slotConfig = { lengthMm: 1000, depthMm: 500, heightMm: 400 },
  slotRotated = false,
  rackNamingFormat = DEFAULT_RACK_NAMING_FORMAT,
  onSaveRackNamingFormat,
  onBatchRenameRacks,
  onClose,
  onInspectLocation,
  onFocusLocation,
  onSelectRack,
  onFocusRack,
  onSaveRack,
  onDeleteRack,
  onOpenLocationGenerator,
}) {
  const { t } = useI18n();
  // Navigation Tabs: 'racks' (Direktori & Pengaturan Rak) | 'locations' (Direktori Lokasi)
  const [activeTab, setActiveTab] = useState('racks');

  // Search & Filter State untuk Rak
  const [rackSearchTerm, setRackSearchTerm] = useState('');
  const [editingRackId, setEditingRackId] = useState(null);
  const [editForm, setEditForm] = useState({
    rackCode: '',
    color: '#2e5b32',
    bayCount: 3,
    depthSlots: 1,
    mergeSlots: false,
    levelCount: 3,
    bayUnitMm: 1000,
    depthUnitMm: 500,
  });
  const [showNamingConfig, setShowNamingConfig] = useState(false);
  const [namingSubTab, setNamingSubTab] = useState('rack');
  const [globalMappingPattern, setGlobalMappingPattern] = useState('{rack}-B{bay}-L{level}-P{position}');
  const [generatingGlobalLocations, setGeneratingGlobalLocations] = useState(false);
  const [namingDraft, setNamingDraft] = useState(() => normalizeRackNamingFormat(rackNamingFormat));
  const [applyingBulkRename, setApplyingBulkRename] = useState(false);
  const [actionSuccessMessage, setActionSuccessMessage] = useState(null);
  const [actionErrorMessage, setActionErrorMessage] = useState(null);
  const [pendingDeleteRack, setPendingDeleteRack] = useState(null);
  const [qrOpenRackId, setQrOpenRackId] = useState(null);
  const [expandedRackId, setExpandedRackId] = useState(null);
  const [selectedBayFilter, setSelectedBayFilter] = useState('ALL');
  const [drawerWidth, setDrawerWidth] = useState(380);
  useEffect(() => {
    if (!isOpen) setDrawerWidth(380);
  }, [isOpen]);
  const [rackLocationsCache, setRackLocationsCache] = useState({});

  useEffect(() => {
    setNamingDraft(normalizeRackNamingFormat(rackNamingFormat));
  }, [rackNamingFormat]);

  const namingPreviewSamples = useMemo(() => {
    return [0, 1, 2].map((i) => formatRackCodeByIndex(namingDraft, i));
  }, [namingDraft]);

  const handleApplyNamingFormatOnly = () => {
    const normalized = { ...normalizeRackNamingFormat(namingDraft), enabled: true };
    if (onSaveRackNamingFormat) {
      onSaveRackNamingFormat(normalized);
    }
    setActionErrorMessage(null);
    setActionSuccessMessage(
      `✓ Format penomoran rak (${namingPreviewSamples[0]}, ${namingPreviewSamples[1]}, ...) disimpan untuk rak baru.`
    );
    setTimeout(() => setActionSuccessMessage(null), 3500);
  };

  const handleApplyNamingToAllRacks = async () => {
    if (!racks.length || applyingBulkRename) return;
    const normalized = { ...normalizeRackNamingFormat(namingDraft), enabled: true };
    const plan = generateRackRenamePlan(racks, normalized);
    setApplyingBulkRename(true);
    setActionErrorMessage(null);
    try {
      if (onBatchRenameRacks) {
        await onBatchRenameRacks(plan, normalized);
      }
      setActionSuccessMessage(
        `✓ ${plan.length} rak berhasil dinomori ulang (${plan[0]?.newCode}${plan.length > 1 ? ` s/d ${plan[plan.length - 1]?.newCode}` : ''}).`
      );
      setTimeout(() => setActionSuccessMessage(null), 3500);
    } catch {
      setActionErrorMessage('Gagal menerapkan penomoran ulang rak.');
      setTimeout(() => setActionErrorMessage(null), 3500);
    } finally {
      setApplyingBulkRename(false);
    }
  };

  // Search & Filter State untuk Lokasi
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedRackId, setSelectedRackId] = useState('');
  const [includeRetired, setIncludeRetired] = useState(false);

  // Data & Pagination State untuk Lokasi
  const [locations, setLocations] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);

  // Overview Statistics State
  const [overview, setOverview] = useState(null);

  // AbortController Ref for cancelling in-flight searches
  const abortControllerRef = useRef(null);
  const debounceTimerRef = useRef(null);

  // 1. Fetch Overview Statistics
  const loadOverview = useCallback(async () => {
    if (!warehouseId) return;
    try {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE_URL}/warehouse-layout/warehouses/${warehouseId}/locations/overview`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json'
        }
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setOverview(json.data);
      }
    } catch {
      // Abaikan error background overview
    }
  }, [warehouseId]);

  // 2. Fetch Locations (First Page / Reset)
  const fetchLocations = useCallback(async (query, status, rackId, retired) => {
    if (!warehouseId) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setError(null);

    try {
      const token = getAuthToken();
      const params = new URLSearchParams({
        limit: '50',
        with_total: 'true'
      });
      if (query && query.trim()) params.append('search', query.trim());
      if (status) params.append('manual_status', status);
      if (rackId) params.append('rack_id', rackId);
      if (retired) params.append('include_retired', 'true');

      const res = await fetch(
        `${API_BASE_URL}/warehouse-layout/warehouses/${warehouseId}/locations?${params.toString()}`,
        {
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json'
          }
        }
      );

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.message || 'Gagal memuat direktori lokasi.');
      }

      setLocations(json.data.locations || []);
      setNextCursor(json.data.next_cursor || null);
      setHasMore(Boolean(json.data.has_more));
      setTotalCount(json.data.total_count ?? 0);
    } catch (err) {
      if (err.name !== 'AbortError') {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [warehouseId]);

  // 3. Load More Locations using Keyset Cursor
  const loadMoreLocations = async () => {
    if (!nextCursor || loadingMore || !warehouseId) return;

    setLoadingMore(true);
    try {
      const token = getAuthToken();
      const params = new URLSearchParams({
        limit: '50',
        cursor: nextCursor
      });
      if (searchTerm && searchTerm.trim()) params.append('search', searchTerm.trim());
      if (statusFilter) params.append('manual_status', statusFilter);
      if (selectedRackId) params.append('rack_id', selectedRackId);
      if (includeRetired) params.append('include_retired', 'true');

      const res = await fetch(
        `${API_BASE_URL}/warehouse-layout/warehouses/${warehouseId}/locations?${params.toString()}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json'
          }
        }
      );

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.message || 'Gagal memuat halaman berikutnya.');
      }

      setLocations((prev) => [...prev, ...(json.data.locations || [])]);
      setNextCursor(json.data.next_cursor || null);
      setHasMore(Boolean(json.data.has_more));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingMore(false);
    }
  };

  // Trigger search with 250ms debounce
  useEffect(() => {
    if (!isOpen) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      fetchLocations(searchTerm, statusFilter, selectedRackId, includeRetired);
    }, 250);

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [isOpen, searchTerm, statusFilter, selectedRackId, includeRetired, fetchLocations]);

  // Load overview saat drawer dibuka
  useEffect(() => {
    if (isOpen) {
      loadOverview();
    }
  }, [isOpen, loadOverview]);

  // Filter Racks berdasarkan kata kunci
  const filteredRacks = useMemo(() => {
    if (!racks || !Array.isArray(racks)) return [];
    if (!rackSearchTerm.trim()) return racks;
    const term = rackSearchTerm.trim().toLowerCase();
    return racks.filter((r) => {
      const code = String(r.rack_code || r.code || '').toLowerCase();
      const id = String(r.id || '').toLowerCase();
      return code.includes(term) || id.includes(term);
    });
  }, [racks, rackSearchTerm]);

  // Rack Inline Edit Handlers
  const handleStartEditRack = (rack) => {
    const defaultBayMm = Number(slotConfig?.lengthMm) || 1000;
    const defaultDepthMm = Number(slotConfig?.depthMm) || 500;
    const bayCountVal = Number(rack.bay_count) || Math.max(1, Math.round((Number(rack.length_mm) || defaultBayMm) / defaultBayMm));
    const bayUnitMm =
      Number(rack.slot_width_mm) ||
      (bayCountVal > 0 && Number(rack.length_mm) > 0 ? Math.round(Number(rack.length_mm) / bayCountVal) : defaultBayMm);
    const depthUnitMm = Number(rack.slot_depth_mm) || defaultDepthMm;
    const depthSlotsVal = Math.max(1, Math.round((Number(rack.depth_mm) || depthUnitMm) / depthUnitMm));

    setEditingRackId(rack.id);
    setEditForm({
      rackCode: rack.rack_code || rack.code || '',
      color: rack.color_hex || '#449e8a',
      bayCount: bayCountVal,
      depthSlots: depthSlotsVal,
      mergeSlots: Boolean(rack.merge_slots),
      levelCount: Number(rack.level_count) || 3,
      bayUnitMm,
      depthUnitMm,
    });
  };

  const handleCancelEditRack = () => {
    setEditingRackId(null);
  };

  const handleSaveEditRack = async (rack) => {
    if (!onSaveRack) return;
    const finalCode = (editForm.rackCode || '').trim().toUpperCase();
    if (!finalCode) {
      setActionErrorMessage('Kode rak wajib diisi!');
      setTimeout(() => setActionErrorMessage(null), 3000);
      return;
    }

    const cellW = editForm.bayUnitMm || Number(slotConfig?.lengthMm) || 1000;
    const cellD = editForm.depthUnitMm || Number(slotConfig?.depthMm) || 500;
    const cellH = Number(slotConfig?.heightMm) || 400;

    const isVert = Boolean(rack.slot_rotated || Number(rack.rotation) === 90 || Number(rack.rotation) === 270);
    const newLen = Math.max(1, Number(editForm.bayCount) || 1) * cellW;
    const newDep = Math.max(1, Number(editForm.depthSlots) || 1) * cellD;
    const newH = Math.max(1000, (Number(editForm.levelCount) || 3) * cellH);

    const updatedPayload = {
      rack_code: finalCode,
      color_hex: editForm.color,
      bay_count: Number(editForm.bayCount),
      level_count: Number(editForm.levelCount),
      length_mm: newLen,
      depth_mm: newDep,
      height_mm: newH,
      slot_width_mm: cellW,
      slot_depth_mm: cellD,
      merge_slots: Number(editForm.depthSlots) > 1 ? Boolean(editForm.mergeSlots) : false,
      rotation: isVert ? 90 : 0,
      slot_rotated: isVert,
    };

    try {
      await onSaveRack(updatedPayload, rack.id);
      setEditingRackId(null);
      setActionErrorMessage(null);
      setActionSuccessMessage(`✓ Rak ${finalCode} berhasil disimpan & diselaraskan!`);
      setTimeout(() => setActionSuccessMessage(null), 3000);
    } catch {
      setActionErrorMessage('Gagal menyimpan perubahan rak.');
      setTimeout(() => setActionErrorMessage(null), 3500);
    }
  };

  const handleDeleteRackConfirm = (rack) => {
    const code = rack.rack_code || rack.code || rack.id;
    setPendingDeleteRack({ id: rack.id, code });
  };

  const handleExecuteDeleteRack = () => {
    if (!pendingDeleteRack) return;
    const { id, code } = pendingDeleteRack;
    setPendingDeleteRack(null);
    if (onDeleteRack) {
      onDeleteRack(id);
      setActionErrorMessage(null);
      setActionSuccessMessage(`✓ Rak "${code}" berhasil dihapus.`);
      setTimeout(() => setActionSuccessMessage(null), 3000);
    }
  };

  const handleFocusRackItem = (rack) => {
    if (onFocusRack) onFocusRack(rack);
    if (onSelectRack) onSelectRack(rack.id);
  };

  const fetchSlotsForRack = useCallback(
    async (rack) => {
      if (!warehouseId || !rack?.id) return;
      const numericRackId = Number(rack.id);
      if (!Number.isInteger(numericRackId) || numericRackId <= 0) {
        setRackLocationsCache((prev) => ({
          ...prev,
          [rack.id]: { loading: false, items: [], error: null },
        }));
        return;
      }

      setRackLocationsCache((prev) => ({
        ...prev,
        [rack.id]: {
          loading: true,
          items: prev[rack.id]?.items || [],
          error: null,
        },
      }));

      try {
        const token = getAuthToken();
        const params = new URLSearchParams({ rack_id: String(numericRackId), limit: '100' });
        const res = await fetch(
          `${API_BASE_URL}/warehouse-layout/warehouses/${warehouseId}/locations?${params.toString()}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/json',
            },
          }
        );
        const json = await res.json();
        if (res.ok && json.success && json.data) {
          setRackLocationsCache((prev) => ({
            ...prev,
            [rack.id]: {
              loading: false,
              items: Array.isArray(json.data.locations) ? json.data.locations : (Array.isArray(json.data.items) ? json.data.items : []),
              error: null,
            },
          }));
        } else {
          setRackLocationsCache((prev) => ({
            ...prev,
            [rack.id]: {
              loading: false,
              items: prev[rack.id]?.items || [],
              error: null,
            },
          }));
        }
      } catch {
        setRackLocationsCache((prev) => ({
          ...prev,
          [rack.id]: {
            loading: false,
            items: prev[rack.id]?.items || [],
            error: null,
          },
        }));
      }
    },
    [warehouseId]
  );

  const handleToggleRackExpand = (rack) => {
    if (!rack) return;
    if (expandedRackId === rack.id) {
      setExpandedRackId(null);
      return;
    }
    setExpandedRackId(rack.id);
    setSelectedBayFilter('ALL');
    if (onSelectRack) onSelectRack(rack.id);
    fetchSlotsForRack(rack);
  };

  if (!isOpen) return null;

  return (
    <div
      className="layout-drawer-panel location-directory-drawer"
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        width: `${drawerWidth}px`,
        maxWidth: '100%',
        backgroundColor: '#ffffff',
        boxShadow: '-6px 0 24px rgba(0, 0, 0, 0.12)',
        borderLeft: '1px solid #e2e8f0',
        zIndex: 1100,
        display: 'flex',
        flexDirection: 'column',
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        animation: 'slideInRight 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Left-edge drag resize handle (min 380px, max 25% screen) */}
      <div
        title="Geser untuk mengubah lebar sidebar (maks 25% layar)"
        onMouseDown={(e) => {
          e.preventDefault();
          const startX = e.clientX;
          const startW = drawerWidth;
          const minW = 380;
          const maxW = Math.max(480, Math.floor(window.innerWidth * 0.35));
          const collapseThreshold = Math.max(420, Math.floor(window.innerWidth * 0.25));
          const onMove = (ev) => {
            const nextW = Math.max(minW, Math.min(maxW, startW + (startX - ev.clientX)));
            setDrawerWidth(nextW);
            if (nextW >= collapseThreshold) {
              window.dispatchEvent(new CustomEvent('susuno:collapse-sidebar'));
            }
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
          left: 0,
          top: 0,
          bottom: 0,
          width: '6px',
          cursor: 'ew-resize',
          zIndex: 10,
        }}
      />
      {/* 1. Header Panel Sleek (Industrial Forest Theme) */}
        <div
          style={{
            padding: '1.1rem 1.4rem',
            borderBottom: '1px solid #e2e8e0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'linear-gradient(180deg, #fbfcf9 0%, #f4f6f0 100%)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div>
              <h3
                style={{
                  margin: 0,
                  fontSize: '1.12rem',
                  fontWeight: 800,
                  color: '#191d17',
                  letterSpacing: '-0.02em',
                }}
              >
                {t('layout.directoryTitle')}
              </h3>
            </div>
          </div>
          <button
            onClick={onClose}
            title="Tutup Panel Direktori"
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              border: '1px solid #dce2d6',
              background: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: '#64748b',
              fontSize: '1rem',
              fontWeight: 700,
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = '#f1f5f9';
              e.currentTarget.style.color = '#1e293b';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = '#ffffff';
              e.currentTarget.style.color = '#64748b';
            }}
          >
            ✕
          </button>
        </div>

        {/* 2. Success / Error Alert Notification Banner */}
        {actionSuccessMessage && (
          <div
            style={{
              padding: '0.65rem 1.4rem',
              background: '#bcf0ba',
              borderBottom: '1px solid #bcf0ba',
              color: '#047857',
              fontSize: '0.82rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              animation: 'fadeIn 0.2s ease',
            }}
          >
            <span>{actionSuccessMessage}</span>
          </div>
        )}

        {actionErrorMessage && (
          <div
            style={{
              padding: '0.65rem 1.4rem',
              background: '#fef2f2',
              borderBottom: '1px solid #fecaca',
              color: '#b91c1c',
              fontSize: '0.82rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              animation: 'fadeIn 0.2s ease',
            }}
          >
            <span>{actionErrorMessage}</span>
            <button
              type="button"
              onClick={() => setActionErrorMessage(null)}
              style={{
                background: 'none',
                border: 'none',
                color: '#b91c1c',
                cursor: 'pointer',
                fontWeight: 700,
                fontSize: '0.85rem',
              }}
              title="Tutup Peringatan"
            >
              ✕
            </button>
          </div>
        )}

        {/* 3. Segmented Navigation Tabs (Dual-Mode: Rak vs Lokasi) */}
        <div
          style={{
            padding: '0.65rem 1.4rem',
            background: '#ffffff',
            borderBottom: '1px solid #e9ece4',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              background: '#f1f4eb',
              padding: '3px',
              borderRadius: '8px',
              width: '100%',
              gap: '4px',
            }}
          >
            <button
              type="button"
              onClick={() => setActiveTab('racks')}
              style={{
                padding: '7px 12px',
                borderRadius: '6px',
                border: 'none',
                fontSize: '0.82rem',
                fontWeight: activeTab === 'racks' ? 700 : 600,
                cursor: 'pointer',
                background: activeTab === 'racks' ? '#2e5b32' : 'transparent',
                color: activeTab === 'racks' ? '#ffffff' : '#525c48',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.45rem',
                transition: 'all 0.18s ease',
                boxShadow: activeTab === 'racks' ? '0 2px 6px rgba(46,91,50, 0.25)' : 'none',
              }}
            >
              <span>{t('layout.racksTab')}</span>
              <span
                style={{
                  background: activeTab === 'racks' ? 'rgba(255,255,255,0.25)' : '#e2e8d8',
                  color: activeTab === 'racks' ? '#ffffff' : '#2e5b32',
                  padding: '1px 6px',
                  borderRadius: '10px',
                  fontSize: '0.7rem',
                  fontWeight: 700,
                }}
              >
                {racks.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('locations')}
              style={{
                padding: '7px 12px',
                borderRadius: '6px',
                border: 'none',
                fontSize: '0.82rem',
                fontWeight: activeTab === 'locations' ? 700 : 600,
                cursor: 'pointer',
                background: activeTab === 'locations' ? '#2e5b32' : 'transparent',
                color: activeTab === 'locations' ? '#ffffff' : '#525c48',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.45rem',
                transition: 'all 0.18s ease',
                boxShadow: activeTab === 'locations' ? '0 2px 6px rgba(46,91,50, 0.25)' : 'none',
              }}
            >
              <span>{t('layout.compartmentsTab')}</span>
              <span
                style={{
                  background: activeTab === 'locations' ? 'rgba(255,255,255,0.25)' : '#e2e8d8',
                  color: activeTab === 'locations' ? '#ffffff' : '#2e5b32',
                  padding: '1px 6px',
                  borderRadius: '10px',
                  fontSize: '0.7rem',
                  fontWeight: 700,
                }}
              >
                {totalCount > 0
                  ? totalCount.toLocaleString('id-ID')
                  : locations.length > 0
                    ? locations.length
                    : (racks || []).reduce((sum, r) => sum + ((Number(r.bay_count) || 1) * (Number(r.level_count) || 1)), 0).toLocaleString('id-ID')}
              </span>
            </button>
          </div>
        </div>

        {/* =========================================================================
            TAB 1: DAFTAR & PENGATURAN TIAP RAK
            ========================================================================= */}
        {activeTab === 'racks' && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            {/* Search Box & Quick Stats Bar */}
            <div
              style={{
                padding: '0.85rem 1.4rem',
                background: '#fafaf9',
                borderBottom: '1px solid #e9ece4',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.65rem',
              }}
            >
              {/* Search Rack Input */}
              <div style={{ position: 'relative' }}>
                <input
                  type="text"
                  placeholder={t('layout.searchRackPlaceholder')}
                  value={rackSearchTerm}
                  onChange={(e) => setRackSearchTerm(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.55rem 2rem 0.55rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid #d4dec6',
                    fontSize: '0.84rem',
                    background: '#ffffff',
                    color: '#191d17',
                    outline: 'none',
                    boxSizing: 'border-box',
                    transition: 'border-color 0.15s ease',
                  }}
                  onFocus={(e) => (e.target.style.borderColor = '#449e8a')}
                  onBlur={(e) => (e.target.style.borderColor = '#d4dec6')}
                />
                {rackSearchTerm && (
                  <button
                    onClick={() => setRackSearchTerm('')}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      border: 'none',
                      background: 'transparent',
                      color: '#94a3b8',
                      cursor: 'pointer',
                      fontWeight: 700,
                      fontSize: '0.85rem',
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Quick Rack Summary Metric Chips */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                <div
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    fontSize: '0.74rem',
                    color: '#475569',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <span style={{ fontWeight: 700, color: '#191d17' }}>{racks.length}</span> Rak
                </div>
                <div
                  style={{
                    padding: '4px 8px',
                    borderRadius: '6px',
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    fontSize: '0.72rem',
                    color: '#475569',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <span style={{ fontWeight: 700, color: '#2e5b32' }}>
                    {racks.reduce((s, r) => s + (Number(r.bay_count) || 1), 0)}
                  </span>{' '}
                  Bay
                </div>
                <div
                  style={{
                    padding: '4px 8px',
                    borderRadius: '6px',
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    fontSize: '0.72rem',
                    color: '#475569',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <span style={{ fontWeight: 700, color: '#2e5b32' }}>
                    {racks.reduce((s, r) => s + (Number(r.bay_count) || 1) * (Number(r.level_count) || 1), 0)}
                  </span>{' '}
                  Slot
                </div>
                <button
                  type="button"
                  onClick={() => setShowNamingConfig((prev) => !prev)}
                  style={{
                    gridColumn: '1 / -1',
                    width: '100%',
                    padding: '6px 10px',
                    borderRadius: '7px',
                    border: showNamingConfig ? '1px solid #2e5b32' : '1px solid #449e8a',
                    background: showNamingConfig ? '#2e5b32' : '#ffffff',
                    color: showNamingConfig ? '#ffffff' : '#2e5b32',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                  title="Atur format penomoran otomatis kode rak"
                >
                  {showNamingConfig ? t('layout.closeNumberingFormat') : t('layout.numberingFormat')}
                </button>
              </div>

              {/* Collapsible Rack Numbering Format Configurator */}
              {showNamingConfig && (
                <div
                  style={{
                    marginTop: '2px',
                    padding: '0.85rem',
                    borderRadius: '10px',
                    background: '#ffffff',
                    border: '1.5px solid #2e5b32',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.7rem',
                    boxShadow: '0 4px 12px rgba(46, 91, 50, 0.08)',
                  }}
                >
                  {/* 2 Sub-Tab: Format Rak & Mapping Lokasi */}
                  <div style={{ display: 'flex', gap: '4px', background: '#f1f5f9', padding: '3px', borderRadius: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setNamingSubTab('rack')}
                      style={{
                        flex: 1,
                        padding: '5px 8px',
                        borderRadius: '6px',
                        border: 'none',
                        background: namingSubTab === 'rack' ? '#2e5b32' : 'transparent',
                        color: namingSubTab === 'rack' ? '#ffffff' : '#475569',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Format Rak
                    </button>
                    <button
                      type="button"
                      onClick={() => setNamingSubTab('mapping')}
                      style={{
                        flex: 1,
                        padding: '5px 8px',
                        borderRadius: '6px',
                        border: 'none',
                        background: namingSubTab === 'mapping' ? '#2e5b32' : 'transparent',
                        color: namingSubTab === 'mapping' ? '#ffffff' : '#475569',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Mapping Lokasi
                    </button>
                  </div>

                  {namingSubTab === 'mapping' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#191d17' }}>
                        Format Mapping Lokasi Global
                      </div>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {[
                          { label: 'Ringkas B/L/P', pattern: '{rack}-B{bay}-L{level}-P{position}' },
                          { label: 'Standar Susuno', pattern: '{aisle}-{rack}-{bay}-{level}-{position}' },
                          { label: 'Angka Saja', pattern: '{rack}-{bay}-{level}-{position}' },
                          { label: 'Slash', pattern: '{rack}/B{bay}/L{level}/P{position}' },
                        ].map((tpl) => (
                          <button
                            key={tpl.label}
                            type="button"
                            onClick={() => setGlobalMappingPattern(tpl.pattern)}
                            style={{
                              padding: '3px 8px',
                              borderRadius: '5px',
                              border: globalMappingPattern === tpl.pattern ? '1px solid #2e5b32' : '1px solid #cbd5e1',
                              background: globalMappingPattern === tpl.pattern ? '#eef3e2' : '#f8f9f5',
                              color: '#2e5b32',
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {tpl.label}
                          </button>
                        ))}
                      </div>
                      <input
                        type="text"
                        value={globalMappingPattern}
                        onChange={(e) => setGlobalMappingPattern(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '6px 8px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          fontSize: '0.76rem',
                          fontFamily: 'monospace',
                          boxSizing: 'border-box',
                        }}
                      />
                      <div style={{ fontSize: '0.72rem', color: '#475569', background: '#f8fafc', padding: '6px 8px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                        Contoh hasil: <strong style={{ color: '#2e5b32' }}>{globalMappingPattern.replace('{aisle}', 'A01').replace('{rack}', 'R-A').replace('{bay}', '01').replace('{level}', '01').replace('{position}', '01')}</strong>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!warehouseId || !racks || racks.length === 0 || generatingGlobalLocations) return;
                          setGeneratingGlobalLocations(true);
                          setActionErrorMessage(null);
                          try {
                            const token = getAuthToken();
                            const res = await fetch(`${API_BASE_URL}/warehouse-layout/warehouses/${warehouseId}/generate-locations`, {
                              method: 'POST',
                              headers: {
                                'Content-Type': 'application/json',
                                Authorization: `Bearer ${token}`,
                                Accept: 'application/json',
                              },
                              body: JSON.stringify({ pattern: globalMappingPattern, separator: '-' }),
                            });
                            const json = await res.json();
                            if (!res.ok) throw new Error(json.message || 'Gagal menerbitkan lokasi global.');
                            setActionSuccessMessage(`✓ ${json.data?.generated_count || 0} lokasi berhasil diterbitkan untuk ${json.data?.rack_count || racks.length} rak!`);
                            setTimeout(() => setActionSuccessMessage(null), 4000);
                            loadOverview();
                            fetchLocations(searchTerm, statusFilter, selectedRackId, includeRetired);
                          } catch (err) {
                            setActionErrorMessage(err.message);
                            setTimeout(() => setActionErrorMessage(null), 4000);
                          } finally {
                            setGeneratingGlobalLocations(false);
                          }
                        }}
                        disabled={!racks || racks.length === 0 || generatingGlobalLocations}
                        style={{
                          padding: '7px 10px',
                          borderRadius: '6px',
                          border: 'none',
                          background: (!racks || racks.length === 0 || generatingGlobalLocations) ? '#94a3b8' : '#2e5b32',
                          color: '#ffffff',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          cursor: racks && racks.length > 0 && !generatingGlobalLocations ? 'pointer' : 'not-allowed',
                        }}
                      >
                        {generatingGlobalLocations ? 'Menerbitkan Lokasi...' : `Terapkan & Terbitkan Lokasi (${racks?.length || 0} Rak)`}
                      </button>
                    </div>
                  ) : (
                  <>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#191d17' }}>
                      Atur Format Penomoran Rak
                    </span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {[
                        { label: 'R-01', mode: 'number', prefix: 'R', separator: '-', digits: 2, startNumber: 1 },
                        { label: 'RAK-001', mode: 'number', prefix: 'RAK', separator: '-', digits: 3, startNumber: 1 },
                        { label: 'A, B, C', mode: 'letter', prefix: '', separator: '', digits: 2, startLetter: 'A' },
                        { label: 'A-01', mode: 'number', prefix: 'A', separator: '-', digits: 2, startNumber: 1 },
                      ].map((tpl) => (
                        <button
                          key={tpl.label}
                          type="button"
                          onClick={() => setNamingDraft((prev) => ({ ...prev, ...tpl }))}
                          style={{
                            padding: '2px 7px',
                            borderRadius: '5px',
                            border: '1px solid #cbd5e1',
                            background: '#f8f9f5',
                            color: '#2e5b32',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Mode Urutan & Prefix & Pemisah */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1fr 1fr', gap: '0.5rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.69rem', fontWeight: 700, color: '#525c48', marginBottom: 3 }}>
                        Mode Urutan
                      </label>
                      <select
                        value={namingDraft.mode}
                        onChange={(e) => setNamingDraft((prev) => ({ ...prev, mode: e.target.value }))}
                        style={{
                          width: '100%',
                          padding: '5px 6px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          fontSize: '0.78rem',
                          fontWeight: 600,
                          color: '#191d17',
                          background: '#ffffff',
                        }}
                      >
                        <option value="number">Angka (01, 02)</option>
                        <option value="letter">Huruf (A, B, C)</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.69rem', fontWeight: 700, color: '#525c48', marginBottom: 3 }}>
                        Prefix (Opsional)
                      </label>
                      <input
                        type="text"
                        maxLength={12}
                        value={namingDraft.prefix}
                        onChange={(e) =>
                          setNamingDraft((prev) => ({
                            ...prev,
                            prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                          }))
                        }
                        placeholder="Contoh: R, RAK"
                        style={{
                          width: '100%',
                          padding: '5px 8px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          fontSize: '0.78rem',
                          fontFamily: 'monospace',
                          fontWeight: 700,
                          color: '#191d17',
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.69rem', fontWeight: 700, color: '#525c48', marginBottom: 3 }}>
                        Pemisah
                      </label>
                      <select
                        value={namingDraft.separator}
                        onChange={(e) => setNamingDraft((prev) => ({ ...prev, separator: e.target.value }))}
                        style={{
                          width: '100%',
                          padding: '5px 6px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          fontSize: '0.78rem',
                          fontWeight: 600,
                          color: '#191d17',
                          background: '#ffffff',
                        }}
                      >
                        <option value="-">Dash (-)</option>
                        <option value="_">Underscore (_)</option>
                        <option value="/">Slash (/)</option>
                        <option value=".">Titik (.)</option>
                        <option value="">Tanpa Pemisah</option>
                      </select>
                    </div>
                  </div>

                  {/* Digit & Start Value */}
                  <div style={{ display: 'grid', gridTemplateColumns: namingDraft.mode === 'number' ? '1fr 1fr' : '1fr', gap: '0.5rem' }}>
                    {namingDraft.mode === 'number' && (
                      <div>
                        <label style={{ display: 'block', fontSize: '0.69rem', fontWeight: 700, color: '#525c48', marginBottom: 3 }}>
                          Jumlah Digit Angka
                        </label>
                        <select
                          value={namingDraft.digits}
                          onChange={(e) => setNamingDraft((prev) => ({ ...prev, digits: Number(e.target.value) }))}
                          style={{
                            width: '100%',
                            padding: '5px 6px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            color: '#191d17',
                            background: '#ffffff',
                          }}
                        >
                          <option value={1}>1 Digit (1, 2, ...)</option>
                          <option value={2}>2 Digit (01, 02, ...)</option>
                          <option value={3}>3 Digit (001, 002, ...)</option>
                        </select>
                      </div>
                    )}

                    <div>
                      <label style={{ display: 'block', fontSize: '0.69rem', fontWeight: 700, color: '#525c48', marginBottom: 3 }}>
                        {namingDraft.mode === 'number' ? 'Mulai Dari Angka' : 'Mulai Dari Huruf'}
                      </label>
                      {namingDraft.mode === 'number' ? (
                        <input
                          type="number"
                          min={0}
                          max={9999}
                          value={namingDraft.startNumber}
                          onChange={(e) =>
                            setNamingDraft((prev) => ({
                              ...prev,
                              startNumber: Math.max(0, Math.min(9999, Number(e.target.value) || 0)),
                            }))
                          }
                          style={{
                            width: '100%',
                            padding: '5px 8px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            color: '#191d17',
                            boxSizing: 'border-box',
                          }}
                        />
                      ) : (
                        <input
                          type="text"
                          maxLength={3}
                          value={namingDraft.startLetter}
                          onChange={(e) =>
                            setNamingDraft((prev) => ({
                              ...prev,
                              startLetter: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') || 'A',
                            }))
                          }
                          style={{
                            width: '100%',
                            padding: '5px 8px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            fontSize: '0.78rem',
                            fontFamily: 'monospace',
                            fontWeight: 700,
                            color: '#191d17',
                            boxSizing: 'border-box',
                          }}
                        />
                      )}
                    </div>
                  </div>

                  {/* Live Preview + Actions */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      paddingTop: '0.45rem',
                      borderTop: '1px solid #e9ece4',
                    }}
                  >
                    <div style={{ fontSize: '0.74rem', color: '#525c48' }}>
                      Pratinjau:{' '}
                      <strong style={{ fontFamily: 'monospace', color: '#2e5b32', background: '#eef3e2', padding: '2px 6px', borderRadius: 4 }}>
                        {namingPreviewSamples.join(', ')}
                      </strong>
                    </div>

                    <div style={{ display: 'flex', gap: '0.4rem' }}>
                      <button
                        type="button"
                        onClick={handleApplyNamingFormatOnly}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '6px',
                          border: '1px solid #2e5b32',
                          background: '#ffffff',
                          color: '#2e5b32',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Simpan Format
                      </button>
                      <button
                        type="button"
                        disabled={racks.length === 0 || applyingBulkRename}
                        onClick={handleApplyNamingToAllRacks}
                        style={{
                          padding: '5px 11px',
                          borderRadius: '6px',
                          border: 'none',
                          background: racks.length === 0 ? '#cbd5e1' : '#2e5b32',
                          color: '#ffffff',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          cursor: racks.length === 0 || applyingBulkRename ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {applyingBulkRename ? 'Menerapkan...' : `Terapkan ke Semua Rak (${racks.length})`}
                      </button>
                    </div>
                  </div>
                  </>
                  )}
                </div>
              )}
            </div>

            {/* List Kartu Tiap Rak (Scrollable) */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '0.85rem 1.4rem' }}>
              {filteredRacks.length === 0 && (
                <div
                  style={{
                    textAlign: 'center',
                    padding: '3rem 1.5rem',
                    background: '#f8fafc',
                    borderRadius: '12px',
                    border: '1px dashed #cbd5e1',
                    color: '#64748b',
                    marginTop: '1rem',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#334155' }}>
                    {rackSearchTerm ? 'Tidak ada rak yang cocok' : 'Belum ada rak di denah gudang'}
                  </div>
                  <div style={{ fontSize: '0.78rem', marginTop: '4px', color: '#64748b', lineHeight: 1.5 }}>
                    {rackSearchTerm
                      ? 'Coba gunakan kata kunci pencarian kode rak lain.'
                      : 'Tambahkan rak baru melalui toolbar Layout -> Kelola Rak -> Tambah Rak.'}
                  </div>
                </div>
              )}

              {filteredRacks.map((rack) => {
                const isEditing = editingRackId === rack.id;
                const isExpanded = expandedRackId === rack.id;
                const rackCodeStr = rack.rack_code || rack.code || `Rak #${rack.id}`;
                const rackColor = rack.color_hex || rack.color || '#449e8a';
                const isVert = Boolean(rack.slot_rotated || rack.rotation === 90 || rack.rotation === 270);
                const cachedRackSlots = rackLocationsCache[rack.id] || { loading: false, items: [] };
                const rackStructure = getRackColumnsAndSlots(rack, slotConfig, cachedRackSlots.items);
                const bayCount = rackStructure.bayCount;
                const levelCount = rackStructure.levelCount;
                const lenM = ((Number(rack.length_mm) || 2000) / 1000).toFixed(1);
                const depM = ((Number(rack.depth_mm) || 1000) / 1000).toFixed(1);
                const heiM = ((Number(rack.height_mm) || 4000) / 1000).toFixed(1);
                const visibleSlots =
                  selectedBayFilter === 'ALL'
                    ? rackStructure.slots
                    : rackStructure.slots.filter((s) => s.bayNumber === Number(selectedBayFilter));

                return (
                  <div
                    key={rack.id}
                    style={{
                      borderRadius: '12px',
                      border: isEditing || isExpanded ? '1.5px solid #2e5b32' : '1px solid #e2e8f0',
                      background: '#ffffff',
                      marginBottom: '0.85rem',
                      overflow: 'hidden',
                      boxShadow:
                        isEditing || isExpanded
                          ? '0 4px 14px rgba(46, 91, 50, 0.14)'
                          : '0 1px 3px rgba(0, 0, 0, 0.04)',
                      transition: 'all 0.2s ease',
                      borderLeft: `5px solid ${rackColor}`,
                    }}
                  >
                    {/* Header Kartu Rak — Klik untuk lihat jumlah kolom & daftar slot */}
                    <div
                      onClick={() => !isEditing && handleToggleRackExpand(rack)}
                      style={{
                        padding: '0.75rem 1rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        background: isEditing || isExpanded ? '#f8faf5' : '#ffffff',
                        borderBottom: '1px solid #f1f5f9',
                        cursor: isEditing ? 'default' : 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                        {/* Barcode Badge Item */}
                        <span
                          style={{
                            fontFamily: 'monospace',
                            fontWeight: 800,
                            fontSize: '0.92rem',
                            color: '#191d17',
                            background: '#f8f9f5',
                            border: '1px solid #d0d7c7',
                            padding: '2px 8px',
                            borderRadius: '5px',
                            letterSpacing: '0.5px',
                          }}
                        >
                          {rackCodeStr}
                        </span>

                        {/* Tombol QR di samping judul rak */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setQrOpenRackId((prev) => (prev === rack.id ? null : rack.id));
                          }}
                          title={`Lihat & Unduh QR Code Rak ${rackCodeStr}`}
                          style={{
                            padding: '2px 7px',
                            borderRadius: '4px',
                            border: '1px solid #2e5b32',
                            background: qrOpenRackId === rack.id ? '#2e5b32' : '#eef3e2',
                            color: qrOpenRackId === rack.id ? '#ffffff' : '#2e5b32',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          QR
                        </button>

                        {/* Orientation Tag */}
                        <span
                          style={{
                            fontSize: '0.68rem',
                            fontWeight: 600,
                            padding: '2px 6px',
                            borderRadius: '4px',
                            background: isVert ? '#ede9fe' : '#fef3c7',
                            color: isVert ? '#5b21b6' : '#78350f',
                            border: isVert ? '1px solid #ddd6fe' : '1px solid #fde68a',
                          }}
                        >
                          {isVert ? 'V' : 'H'}
                        </span>
                      </div>

                      {/* Tombol Toggle Edit */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isEditing) handleCancelEditRack();
                          else handleStartEditRack(rack);
                        }}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '6px',
                          border: isEditing ? '1px solid #cbd5e1' : '1px solid #d4dec6',
                          background: isEditing ? '#ffffff' : '#f4f6f0',
                          color: isEditing ? '#64748b' : '#2e5b32',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {isEditing ? '✕ Batal' : 'Atur Rak'}
                      </button>
                    </div>

                    {/* Mode Normal: Info Grid & Action Bar */}
                    {!isEditing && (
                      <div
                        onClick={() => handleToggleRackExpand(rack)}
                        style={{ padding: '0.75rem 1rem', cursor: 'pointer' }}
                      >
                        {/* Metrics Pills Grid */}
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(3, 1fr)',
                            gap: '0.5rem',
                            marginBottom: '0.75rem',
                            fontSize: '0.74rem',
                          }}
                        >
                          <div
                            style={{
                              padding: '5px 8px',
                              borderRadius: '6px',
                              background: '#f8fafc',
                              border: '1px solid #e2e8f0',
                            }}
                          >
                            <div style={{ color: '#64748b', fontSize: '0.64rem' }}>Dimensi</div>
                            <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '0.7rem', whiteSpace: 'nowrap' }}>
                              {lenM}×{depM}×{heiM}m
                            </div>
                          </div>
                          <div
                            style={{
                              padding: '5px 7px',
                              borderRadius: '6px',
                              background: '#f8fafc',
                              border: '1px solid #e2e8f0',
                            }}
                          >
                            <div style={{ color: '#64748b', fontSize: '0.64rem' }}>Struktur</div>
                            <div style={{ fontWeight: 700, color: '#2e5b32', fontSize: '0.7rem', whiteSpace: 'nowrap' }}>
                              {bayCount} Kol × {levelCount} Lvl
                            </div>
                          </div>
                          <div
                            style={{
                              padding: '5px 7px',
                              borderRadius: '6px',
                              background: '#f8fafc',
                              border: '1px solid #e2e8f0',
                            }}
                          >
                            <div style={{ color: '#64748b', fontSize: '0.64rem' }}>Total Slot</div>
                            <div style={{ fontWeight: 700, color: '#2e5b32', fontSize: '0.7rem', whiteSpace: 'nowrap' }}>
                              {rackStructure.totalSlots} Slot
                            </div>
                          </div>
                        </div>

                        {/* Action Buttons Toolbar */}
                        <div
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            display: 'flex',
                            gap: '0.4rem',
                            flexWrap: 'wrap',
                            paddingTop: '0.5rem',
                            borderTop: '1px solid #f1f5f9',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => handleToggleRackExpand(rack)}
                            title="Tampilkan rincian jumlah kolom dan semua slot di rak ini"
                            style={{
                              padding: '5px 9px',
                              borderRadius: '6px',
                              border: '1px solid #2e5b32',
                              background: isExpanded ? '#2e5b32' : '#ffffff',
                              color: isExpanded ? '#ffffff' : '#2e5b32',
                              fontSize: '0.74rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            {isExpanded ? 'Tutup Slot' : `Slot (${rackStructure.totalSlots})`}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleFocusRackItem(rack)}
                            title="Fokuskan kamera denah pada rak ini"
                            style={{
                              padding: '5px 9px',
                              borderRadius: '6px',
                              border: '1px solid #449e8a',
                              background: '#bcf0ba',
                              color: '#2e5b32',
                              fontSize: '0.74rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            Sorot
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              downloadQrLabelPng({
                                code: rackCodeStr,
                                eyebrow: 'QR CODE RAK GUDANG',
                                sublabel: `Rak ${rackCodeStr} • ${bayCount} Kolom × ${levelCount} Level`,
                              })
                            }
                            title={`Unduh stiker QR Code untuk Rak ${rackCodeStr}`}
                            style={{
                              padding: '5px 9px',
                              borderRadius: '6px',
                              border: '1px solid #2e5b32',
                              background: '#eef3e2',
                              color: '#2e5b32',
                              fontSize: '0.74rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            Unduh QR
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteRackConfirm(rack)}
                            title="Hapus rak ini dari denah gudang"
                            style={{
                              marginLeft: 'auto',
                              padding: '5px 10px',
                              borderRadius: '6px',
                              border: '1px solid #b91c1c',
                              background: '#dc2626',
                              color: '#ffffff',
                              fontSize: '0.74rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            Hapus
                          </button>
                        </div>

                        {/* Inline QR Code Preview di dalam kartu rak */}
                        {qrOpenRackId === rack.id && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              marginTop: '0.65rem',
                              padding: '0.75rem',
                              borderRadius: '8px',
                              background: '#f8f9f5',
                              border: '1px solid #d0d7c7',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '12px',
                            }}
                          >
                            <div style={{ padding: '6px', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#ffffff', flexShrink: 0 }}>
                              <LayoutQrCode code={rackCodeStr} size={88} />
                            </div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#191d17' }}>
                                QR Code Rak {rackCodeStr}
                              </div>
                              <div style={{ fontSize: '0.7rem', color: '#475569', marginTop: '2px', marginBottom: '8px' }}>
                                {bayCount} Kolom × {levelCount} Level
                              </div>
                              <button
                                type="button"
                                className="btn-layout-control btn-layout-primary"
                                style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                                onClick={() =>
                                  downloadQrLabelPng({
                                    code: rackCodeStr,
                                    eyebrow: 'QR CODE RAK GUDANG',
                                    sublabel: `Rak ${rackCodeStr} • ${bayCount} Kolom × ${levelCount} Level`,
                                  })
                                }
                              >
                                Unduh QR
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Panel Detail Kolom & Daftar Slot saat Rak Dipencet */}
                        {isExpanded && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              marginTop: '0.75rem',
                              padding: '0.75rem',
                              borderRadius: '8px',
                              background: '#f8f9f5',
                              border: '1px solid #d0d7c7',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '8px',
                                flexWrap: 'wrap',
                                marginBottom: '0.55rem',
                              }}
                            >
                              <div>
                                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#191d17' }}>
                                  Struktur {bayCount} Kolom • {levelCount} Level • {rackStructure.totalSlots} Slot
                                </div>
                              </div>

                              {rackStructure.registeredCount === 0 && onOpenLocationGenerator && (
                                <button
                                  type="button"
                                  onClick={() => onOpenLocationGenerator(rack)}
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: '6px',
                                    border: '1px solid #2e5b32',
                                    background: '#ffffff',
                                    color: '#2e5b32',
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  Daftarkan Slot
                                </button>
                              )}
                            </div>

                            {/* Filter Kolom (Bay 1 .. Bay N) */}
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px',
                                flexWrap: 'wrap',
                                marginBottom: '0.6rem',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => setSelectedBayFilter('ALL')}
                                style={{
                                  padding: '3px 8px',
                                  borderRadius: '999px',
                                  border:
                                    selectedBayFilter === 'ALL'
                                      ? '1px solid #2e5b32'
                                      : '1px solid #d0d7c7',
                                  background: selectedBayFilter === 'ALL' ? '#2e5b32' : '#ffffff',
                                  color: selectedBayFilter === 'ALL' ? '#ffffff' : '#191d17',
                                  fontSize: '0.69rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                              >
                                Semua Kolom ({bayCount})
                              </button>
                              {rackStructure.columns.map((col) => {
                                const isBayActive = selectedBayFilter === col.bayNumber;
                                return (
                                  <button
                                    key={col.bayNumber}
                                    type="button"
                                    onClick={() => setSelectedBayFilter(col.bayNumber)}
                                    style={{
                                      padding: '3px 8px',
                                      borderRadius: '999px',
                                      border: isBayActive
                                        ? '1px solid #2e5b32'
                                        : '1px solid #d0d7c7',
                                      background: isBayActive ? '#2e5b32' : '#ffffff',
                                      color: isBayActive ? '#ffffff' : '#525c48',
                                      fontSize: '0.69rem',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    Kolom {col.bayNumber} ({col.slotCount})
                                  </button>
                                );
                              })}
                            </div>

                            {/* Daftar Semua Slot pada Kolom Terpilih */}
                            <div
                              style={{
                                maxHeight: '220px',
                                overflowY: 'auto',
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))',
                                gap: '6px',
                                paddingRight: '2px',
                              }}
                            >
                              {visibleSlots.map((slot) => {
                                const badge = slot.status ? getStatusBadge(slot.status) : null;
                                return (
                                  <div
                                    key={slot.key}
                                    onClick={() => {
                                      if (slot.dbLocation?.id && onInspectLocation) {
                                        onInspectLocation(slot.dbLocation.id);
                                      }
                                    }}
                                    title={
                                      slot.dbLocation
                                        ? `Klik untuk inspeksi detail slot ${slot.code}`
                                        : `Alamat slot ${slot.code}`
                                    }
                                    style={{
                                      padding: '7px 8px',
                                      borderRadius: '7px',
                                      background: '#ffffff',
                                      border: slot.isRegistered
                                        ? '1px solid #86c9a2'
                                        : '1px solid #dfe4d9',
                                      cursor: slot.dbLocation ? 'pointer' : 'default',
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '8px',
                                    }}
                                  >
                                    <LayoutQrCode code={slot.code} size={42} />
                                    <div style={{ flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'space-between',
                                          gap: '4px',
                                        }}
                                      >
                                        <span
                                          style={{
                                            fontFamily: 'monospace',
                                            fontSize: '0.72rem',
                                            fontWeight: 800,
                                            color: '#191d17',
                                            wordBreak: 'break-all',
                                          }}
                                        >
                                          {slot.code}
                                        </span>
                                        <span
                                          style={{
                                            fontSize: '0.6rem',
                                            fontWeight: 700,
                                            padding: '1px 5px',
                                            borderRadius: '4px',
                                            flexShrink: 0,
                                            background: badge ? badge.bg : '#eef3e2',
                                            color: badge ? badge.color : '#2e5b32',
                                          }}
                                        >
                                          {badge ? badge.label : 'Skema'}
                                        </span>
                                      </div>
                                      <div style={{ fontSize: '0.66rem', color: '#525c48' }}>
                                        Kolom #{slot.bayNumber} • Lvl {slot.levelNumber} • Slot #{slot.positionNumber}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          downloadQrLabelPng({
                                            code: slot.code,
                                            eyebrow: 'QR CODE SLOT RAK',
                                            sublabel: `Rak ${rackCodeStr} • Kolom ${slot.bayNumber} • Level ${slot.levelNumber} • Slot #${slot.positionNumber}`,
                                          });
                                        }}
                                        style={{
                                          alignSelf: 'flex-start',
                                          marginTop: '2px',
                                          padding: '2px 7px',
                                          fontSize: '0.66rem',
                                          fontWeight: 700,
                                          color: '#2e5b32',
                                          background: '#eef3e2',
                                          border: '1px solid #2e5b32',
                                          borderRadius: '4px',
                                          cursor: 'pointer',
                                        }}
                                      >
                                        Unduh QR
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Mode Inline Editing: Form Pengaturan Lengkap */}
                    {isEditing && (
                      <div
                        style={{
                          padding: '0.9rem 1rem',
                          background: '#fafbf9',
                          borderTop: '1px solid #e9ece4',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.85rem',
                        }}
                      >
                        {/* 1. Input Nama / Kode Rak */}
                        <div>
                          <label
                            style={{
                              display: 'block',
                              fontSize: '0.76rem',
                              fontWeight: 700,
                              color: '#191d17',
                              marginBottom: '4px',
                            }}
                          >
                            Kode / Nama Rak:
                          </label>
                          <input
                            type="text"
                            value={editForm.rackCode}
                            onChange={(e) =>
                              setEditForm((prev) => ({ ...prev, rackCode: e.target.value.toUpperCase() }))
                            }
                            placeholder="Contoh: A-01, FAST-01, dsb."
                            style={{
                              width: '100%',
                              padding: '6px 10px',
                              borderRadius: '6px',
                              border: '1px solid #cbd5e1',
                              fontSize: '0.85rem',
                              fontFamily: 'monospace',
                              fontWeight: 700,
                              outline: 'none',
                              boxSizing: 'border-box',
                            }}
                          />
                        </div>

                        {/* 2. Pilihan Warna Rak (Color Presets & Picker) */}
                        <div>
                          <label
                            style={{
                              display: 'block',
                              fontSize: '0.76rem',
                              fontWeight: 700,
                              color: '#191d17',
                              marginBottom: '6px',
                            }}
                          >
                            Warna Rak (Indikator Zona / Kategori):
                          </label>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                            {COLOR_PRESETS.map((p) => {
                              const isSelected = editForm.color === p.hex;
                              return (
                                <button
                                  key={p.hex}
                                  type="button"
                                  onClick={() => setEditForm((prev) => ({ ...prev, color: p.hex }))}
                                  title={p.name}
                                  style={{
                                    width: '24px',
                                    height: '24px',
                                    borderRadius: '50%',
                                    backgroundColor: p.hex,
                                    border: isSelected ? '2px solid #191d17' : '1px solid rgba(0,0,0,0.2)',
                                    cursor: 'pointer',
                                    outline: isSelected ? '2px solid #449e8a' : 'none',
                                    outlineOffset: '1px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: '#ffffff',
                                    fontSize: '0.65rem',
                                    fontWeight: 800,
                                  }}
                                >
                                  {isSelected ? '✓' : ''}
                                </button>
                              );
                            })}

                            {/* Custom Hex Color Picker Input */}
                            <input
                              type="color"
                              value={editForm.color}
                              onChange={(e) => setEditForm((prev) => ({ ...prev, color: e.target.value }))}
                              title="Pilih warna custom"
                              style={{
                                width: '28px',
                                height: '26px',
                                padding: '1px',
                                borderRadius: '4px',
                                border: '1px solid #cbd5e1',
                                cursor: 'pointer',
                                background: '#ffffff',
                              }}
                            />
                            <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>
                              {editForm.color}
                            </span>
                          </div>
                        </div>

                        {/* 3. Pengaturan Jumlah Bay, Kedalaman (Lebar) & Level */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.6rem' }}>
                          <div>
                            <label
                              style={{
                                display: 'block',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                color: '#191d17',
                                marginBottom: '4px',
                              }}
                            >
                              Jumlah Bay (Kolom):
                            </label>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditForm((prev) => ({ ...prev, bayCount: Math.max(1, prev.bayCount - 1) }))
                                }
                                style={{
                                  width: '28px',
                                  height: '28px',
                                  borderRadius: '5px',
                                  border: '1px solid #cbd5e1',
                                  background: '#ffffff',
                                  cursor: 'pointer',
                                  fontWeight: 700,
                                }}
                              >
                                -
                              </button>
                              <input
                                type="number"
                                min={1}
                                max={15}
                                value={editForm.bayCount}
                                onChange={(e) =>
                                  setEditForm((prev) => ({
                                    ...prev,
                                    bayCount: Math.max(1, Math.min(15, Number(e.target.value) || 1)),
                                  }))
                                }
                                style={{
                                  width: '45px',
                                  textAlign: 'center',
                                  padding: '4px',
                                  borderRadius: '5px',
                                  border: '1px solid #cbd5e1',
                                  fontWeight: 700,
                                  fontSize: '0.84rem',
                                }}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setEditForm((prev) => ({ ...prev, bayCount: Math.min(15, prev.bayCount + 1) }))
                                }
                                style={{
                                  width: '28px',
                                  height: '28px',
                                  borderRadius: '5px',
                                  border: '1px solid #cbd5e1',
                                  background: '#ffffff',
                                  cursor: 'pointer',
                                  fontWeight: 700,
                                }}
                              >
                                +
                              </button>
                            </div>
                          </div>

                          <div>
                            <label
                              style={{
                                display: 'block',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                color: '#191d17',
                                marginBottom: '4px',
                              }}
                            >
                              Lebar / Kedalaman (Slot):
                            </label>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditForm((prev) => ({ ...prev, depthSlots: Math.max(1, prev.depthSlots - 1) }))
                                }
                                style={{
                                  width: '28px',
                                  height: '28px',
                                  borderRadius: '5px',
                                  border: '1px solid #cbd5e1',
                                  background: '#ffffff',
                                  cursor: 'pointer',
                                  fontWeight: 700,
                                }}
                              >
                                -
                              </button>
                              <input
                                type="number"
                                min={1}
                                max={6}
                                value={editForm.depthSlots}
                                onChange={(e) =>
                                  setEditForm((prev) => ({
                                    ...prev,
                                    depthSlots: Math.max(1, Math.min(6, Number(e.target.value) || 1)),
                                  }))
                                }
                                style={{
                                  width: '45px',
                                  textAlign: 'center',
                                  padding: '4px',
                                  borderRadius: '5px',
                                  border: '1px solid #cbd5e1',
                                  fontWeight: 700,
                                  fontSize: '0.84rem',
                                }}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setEditForm((prev) => ({ ...prev, depthSlots: Math.min(6, prev.depthSlots + 1) }))
                                }
                                style={{
                                  width: '28px',
                                  height: '28px',
                                  borderRadius: '5px',
                                  border: '1px solid #cbd5e1',
                                  background: '#ffffff',
                                  cursor: 'pointer',
                                  fontWeight: 700,
                                }}
                              >
                                +
                              </button>
                            </div>
                            {editForm.depthSlots > 1 && (
                              <label
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  marginTop: '6px',
                                  fontSize: '0.71rem',
                                  fontWeight: 600,
                                  color: '#0f172a',
                                  cursor: 'pointer',
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={Boolean(editForm.mergeSlots)}
                                  onChange={(e) =>
                                    setEditForm((prev) => ({ ...prev, mergeSlots: e.target.checked }))
                                  }
                                  style={{ accentColor: '#0891b2', cursor: 'pointer', margin: 0 }}
                                />
                                Gabung jadi 1 slot lebar
                              </label>
                            )}
                          </div>

                          <div>
                            <label
                              style={{
                                display: 'block',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                color: '#191d17',
                                marginBottom: '4px',
                              }}
                            >
                              Jumlah Level (Tingkat):
                            </label>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditForm((prev) => ({ ...prev, levelCount: Math.max(1, prev.levelCount - 1) }))
                                }
                                style={{
                                  width: '28px',
                                  height: '28px',
                                  borderRadius: '5px',
                                  border: '1px solid #cbd5e1',
                                  background: '#ffffff',
                                  cursor: 'pointer',
                                  fontWeight: 700,
                                }}
                              >
                                -
                              </button>
                              <input
                                type="number"
                                min={1}
                                max={8}
                                value={editForm.levelCount}
                                onChange={(e) =>
                                  setEditForm((prev) => ({
                                    ...prev,
                                    levelCount: Math.max(1, Math.min(8, Number(e.target.value) || 1)),
                                  }))
                                }
                                style={{
                                  width: '45px',
                                  textAlign: 'center',
                                  padding: '4px',
                                  borderRadius: '5px',
                                  border: '1px solid #cbd5e1',
                                  fontWeight: 700,
                                  fontSize: '0.84rem',
                                }}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setEditForm((prev) => ({ ...prev, levelCount: Math.min(8, prev.levelCount + 1) }))
                                }
                                style={{
                                  width: '28px',
                                  height: '28px',
                                  borderRadius: '5px',
                                  border: '1px solid #cbd5e1',
                                  background: '#ffffff',
                                  cursor: 'pointer',
                                  fontWeight: 700,
                                }}
                              >
                                +
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* 4. Action Buttons Save / Cancel */}
                        <div
                          style={{
                            display: 'flex',
                            gap: '0.5rem',
                            justifyContent: 'flex-end',
                            marginTop: '4px',
                            paddingTop: '6px',
                            borderTop: '1px solid #e9ece4',
                          }}
                        >
                          <button
                            type="button"
                            onClick={handleCancelEditRack}
                            style={{
                              padding: '6px 12px',
                              borderRadius: '6px',
                              border: '1px solid #cbd5e1',
                              background: '#ffffff',
                              color: '#64748b',
                              fontSize: '0.78rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEditRack(rack)}
                            style={{
                              padding: '6px 14px',
                              borderRadius: '6px',
                              border: 'none',
                              background: '#2e5b32',
                              color: '#ffffff',
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              boxShadow: '0 2px 5px rgba(46,91,50, 0.25)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            Simpan Perubahan
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* =========================================================================
            TAB 2: DIREKTORI LOKASI (100.000+ LOKASI DENGAN KEYSET CURSOR)
            ========================================================================= */}
        {activeTab === 'locations' && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            {/* Overview Statistics Banner */}
            {overview && (
              <div
                style={{
                  padding: '0.75rem 1.4rem',
                  background: '#f8f9f5',
                  borderBottom: '1px solid #e9ece4',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 1fr)',
                  gap: '0.5rem',
                  textAlign: 'center',
                }}
              >
                <div
                  style={{
                    background: '#ffffff',
                    padding: '0.45rem',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                  }}
                >
                  <div style={{ fontSize: '0.65rem', color: '#64748b', fontWeight: 600 }}>Total Lokasi</div>
                  <div style={{ fontWeight: 800, fontSize: '0.96rem', color: '#191d17', marginTop: '2px' }}>
                    {overview.total_locations.toLocaleString('id-ID')}
                  </div>
                </div>
                <div
                  style={{
                    background: '#ffffff',
                    padding: '0.45rem',
                    borderRadius: '8px',
                    border: '1px solid #bcf0ba',
                  }}
                >
                  <div style={{ fontSize: '0.65rem', color: '#2e5b32', fontWeight: 600 }}>Aktif</div>
                  <div style={{ fontWeight: 800, fontSize: '0.96rem', color: '#2e5b32', marginTop: '2px' }}>
                    {overview.active_locations.toLocaleString('id-ID')}
                  </div>
                </div>
                <div
                  style={{
                    background: '#ffffff',
                    padding: '0.45rem',
                    borderRadius: '8px',
                    border: '1px solid #fef2f2',
                  }}
                >
                  <div style={{ fontSize: '0.65rem', color: '#dc2626', fontWeight: 600 }}>Terblokir</div>
                  <div style={{ fontWeight: 800, fontSize: '0.96rem', color: '#dc2626', marginTop: '2px' }}>
                    {overview.blocked_locations.toLocaleString('id-ID')}
                  </div>
                </div>
                <div
                  style={{
                    background: '#ffffff',
                    padding: '0.45rem',
                    borderRadius: '8px',
                    border: '1px solid #fde68a',
                  }}
                >
                  <div style={{ fontSize: '0.65rem', color: '#d97706', fontWeight: 600 }}>Servis</div>
                  <div style={{ fontWeight: 800, fontSize: '0.96rem', color: '#d97706', marginTop: '2px' }}>
                    {overview.maintenance_locations.toLocaleString('id-ID')}
                  </div>
                </div>
              </div>
            )}

            {/* Search & Filter Controls */}
            <div style={{ padding: '0.85rem 1.4rem', borderBottom: '1px solid #e2e8f0', background: '#ffffff' }}>
              {/* Search Box */}
              <div style={{ position: 'relative', marginBottom: '0.65rem' }}>
                <input
                  type="text"
                  placeholder="Cari kode lokasi kompartemen (misal: A-01-RACK-001)..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.55rem 2rem 0.55rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid #d4dec6',
                    fontSize: '0.84rem',
                    background: '#ffffff',
                    color: '#191d17',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
                {searchTerm && (
                  <button
                    onClick={() => setSearchTerm('')}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      border: 'none',
                      background: 'transparent',
                      color: '#94a3b8',
                      cursor: 'pointer',
                      fontWeight: 700,
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Filter Chips & Rack Dropdown */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                  {[
                    { id: '', label: 'Semua' },
                    { id: 'ACTIVE', label: 'Aktif' },
                    { id: 'BLOCKED', label: 'Blokir' },
                    { id: 'MAINTENANCE', label: 'Servis' },
                    { id: 'RETIRED', label: 'Retired' },
                  ].map((chip) => (
                    <button
                      key={chip.id}
                      onClick={() => setStatusFilter(chip.id)}
                      style={{
                        padding: '4px 9px',
                        borderRadius: '12px',
                        fontSize: '0.74rem',
                        fontWeight: 600,
                        border: statusFilter === chip.id ? '1px solid #449e8a' : '1px solid #e2e8f0',
                        background: statusFilter === chip.id ? '#bcf0ba' : '#ffffff',
                        color: statusFilter === chip.id ? '#2e5b32' : '#64748b',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                {/* Rack Filter Dropdown */}
                {racks.length > 0 && (
                  <select
                    value={selectedRackId}
                    onChange={(e) => setSelectedRackId(e.target.value)}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      fontSize: '0.74rem',
                      color: '#334155',
                      marginLeft: 'auto',
                      background: '#ffffff',
                      outline: 'none',
                    }}
                  >
                    <option value="">Semua Rak ({racks.length})</option>
                    {racks.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.rack_code || r.code || r.id}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {/* Results Counter Header */}
            <div
              style={{
                padding: '0.45rem 1.4rem',
                background: '#f8fafc',
                borderBottom: '1px solid #e2e8f0',
                fontSize: '0.75rem',
                color: '#64748b',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>
                Menampilkan <strong>{locations.length}</strong>{' '}
                {totalCount > 0 ? `dari ${totalCount.toLocaleString('id-ID')}` : ''} lokasi
              </span>
              {loading && <span style={{ color: '#2e5b32', fontWeight: 700 }}>Mencari lokasi...</span>}
            </div>

            {/* Table Content List Lokasi */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '0.65rem 1.4rem' }}>
              {error && (
                <div
                  style={{
                    padding: '0.75rem',
                    background: '#fef2f2',
                    border: '1px solid #fef2f2',
                    borderRadius: '8px',
                    color: '#dc2626',
                    fontSize: '0.8rem',
                    margin: '0.5rem 0',
                  }}
                >
                  <strong>Error:</strong> {error}
                </div>
              )}

              {!loading && locations.length === 0 && !error && (
                <div
                  style={{
                    textAlign: 'center',
                    padding: '3rem 1.5rem',
                    background: '#f8fafc',
                    borderRadius: '12px',
                    border: '1px dashed #cbd5e1',
                    color: '#64748b',
                    marginTop: '1rem',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#334155' }}>
                    Tidak ada lokasi yang cocok
                  </div>
                  <div style={{ fontSize: '0.78rem', marginTop: '4px', color: '#64748b' }}>
                    Coba ubah kata kunci pencarian atau terbitkan lokasi dari Format Penomoran.
                  </div>
                  {racks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('racks');
                        setShowNamingConfig(true);
                        setNamingSubTab('mapping');
                      }}
                      style={{
                        marginTop: '0.85rem',
                        padding: '6px 14px',
                        borderRadius: '8px',
                        border: 'none',
                        background: '#2e5b32',
                        color: '#ffffff',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Buka Format Penomoran → Mapping Lokasi
                    </button>
                  )}
                </div>
              )}

              {locations.map((loc) => {
                const badge = getStatusBadge(loc.manual_status);
                return (
                  <div
                    key={loc.id}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'stretch',
                      padding: '0.65rem 0.8rem',
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                      background: '#ffffff',
                      marginBottom: '0.5rem',
                      gap: '0.5rem',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                      transition: 'border-color 0.15s ease',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.borderColor = '#449e8a')}
                    onMouseLeave={(e) => (e.currentTarget.style.borderColor = '#e2e8f0')}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
                      <LayoutQrCode code={loc.location_code} size={38} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '3px', flexWrap: 'wrap' }}>
                          <span
                            style={{
                              fontFamily: 'monospace',
                              fontWeight: 800,
                              fontSize: '0.88rem',
                              color: '#191d17',
                            }}
                          >
                            {loc.location_code}
                          </span>
                          <span
                            style={{
                              fontSize: '0.66rem',
                              fontWeight: 700,
                              color: badge.color,
                              background: badge.bg,
                              border: `1px solid ${badge.border}`,
                              borderRadius: '10px',
                              padding: '1px 6px',
                            }}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                          Rak: <strong style={{ color: '#191d17' }}>{loc.rack_code}</strong> | Bay #{loc.bay_number} |
                          Lvl #{loc.level_number} | Pos #{loc.position_number}
                          {loc.aisle_code ? ` | Lorong ${loc.aisle_code}` : ''}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() =>
                          downloadQrLabelPng({
                            code: loc.location_code,
                            eyebrow: 'QR CODE SLOT LOKASI',
                            sublabel: `Rak ${loc.rack_code} • Bay #${loc.bay_number} • Level #${loc.level_number} • Pos #${loc.position_number}`,
                          })
                        }
                        title={`Unduh QR Code Lokasi ${loc.location_code}`}
                        style={{
                          padding: '5px 9px',
                          borderRadius: '5px',
                          border: '1px solid #2e5b32',
                          background: '#eef3e2',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          color: '#2e5b32',
                          cursor: 'pointer',
                        }}
                      >
                        Unduh QR
                      </button>
                      <button
                        onClick={() => onInspectLocation && onInspectLocation(loc.id)}
                        title="Inspeksi Detail Lokasi"
                        style={{
                          padding: '5px 9px',
                          borderRadius: '5px',
                          border: '1px solid #cbd5e1',
                          background: '#f8fafc',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          color: '#334155',
                          cursor: 'pointer',
                        }}
                      >
                        Detail
                      </button>
                      <button
                        onClick={() => onFocusLocation && onFocusLocation(loc)}
                        title="Sorot Posisi Rak di Denah"
                        style={{
                          padding: '5px 9px',
                          borderRadius: '5px',
                          border: '1px solid #449e8a',
                          background: '#bcf0ba',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          color: '#2e5b32',
                          cursor: 'pointer',
                        }}
                      >
                        Sorot
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Keyset Cursor Load More Button */}
              {hasMore && (
                <div style={{ textAlign: 'center', margin: '1rem 0' }}>
                  <button
                    onClick={loadMoreLocations}
                    disabled={loadingMore}
                    style={{
                      padding: '0.55rem 1.25rem',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      width: '100%',
                      background: '#f8f9f5',
                      border: '1px dashed #449e8a',
                      borderRadius: '8px',
                      color: '#2e5b32',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {loadingMore ? 'Memuat 50 lokasi berikutnya...' : 'Muat 50 Lokasi Berikutnya'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 4. Drawer Footer */}
        <div
          style={{
            padding: '0.75rem 1.4rem',
            borderTop: '1px solid #e2e8e0',
            background: '#fafaf9',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '0.75rem',
            color: '#64748b',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: '#449e8a' }} />
            <span>SUSUNO Directory Engine (O(log N) Keyset Cursor)</span>
          </div>
          <button
            onClick={onClose}
            style={{
              padding: '0.4rem 0.95rem',
              fontSize: '0.76rem',
              fontWeight: 600,
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#334155',
              cursor: 'pointer',
            }}
          >
            Tutup
          </button>
        </div>

        {/* Custom Confirmation Modal (Pengganti window.confirm) */}
        {pendingDeleteRack && (
          <div
            className="layout-modal-backdrop"
            style={{ zIndex: 9999 }}
            onClick={() => setPendingDeleteRack(null)}
          >
            <div
              className="layout-modal-card"
              style={{ maxWidth: 420 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="layout-modal-header" style={{ backgroundColor: '#fef2f2', borderBottomColor: '#fecaca' }}>
                <div
                  className="layout-modal-icon-warning"
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 8,
                    backgroundColor: '#fee2e2',
                    color: '#b91c1c',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1.1rem',
                    fontWeight: 800,
                    flexShrink: 0,
                  }}
                >
                  !
                </div>
                <div>
                  <h3 className="layout-modal-title">Konfirmasi Hapus Rak</h3>
                  <p className="layout-modal-subtitle">
                    Rak <strong>"{pendingDeleteRack.code}"</strong> akan dihapus dari denah gudang.
                  </p>
                </div>
              </div>
              <div className="layout-modal-body">
                <p style={{ margin: 0, fontSize: '0.84rem', color: '#475569', lineHeight: 1.5 }}>
                  Apakah Anda yakin ingin menghapus rak <strong>{pendingDeleteRack.code}</strong> dari tata letak kanvas? Anda masih dapat membatalkannya dengan tombol Undo sebelum menyimpan.
                </p>
              </div>
              <div className="layout-modal-footer">
                <button
                  type="button"
                  className="btn-layout-control"
                  onClick={() => setPendingDeleteRack(null)}
                >
                  Batal
                </button>
                <button
                  type="button"
                  className="btn-layout-control"
                  style={{
                    backgroundColor: '#dc2626',
                    color: '#ffffff',
                    borderColor: '#dc2626',
                  }}
                  onClick={handleExecuteDeleteRack}
                >
                  Hapus Rak
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
  );
}

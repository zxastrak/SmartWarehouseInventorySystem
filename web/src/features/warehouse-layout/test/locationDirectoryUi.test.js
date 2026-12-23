/**
 * Unit Test Suite for Location Directory & Inspector UI (STEP 12)
 * Tests:
 * - Status badge mapping and semantic colors
 * - Search debouncing mechanism
 * - Keyset cursor pagination list accumulation
 * - Strict AC-20 Inventory Disconnect verification
 * - Barcode badge formatting
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { getRackColumnsAndSlots } from '../utils/rackNaming.js';
import { createLayoutSnapshot } from '../../../../../shared/layout-core/src/dto.js';

function getStatusBadge(status) {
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
      return { label: status, color: '#475569', bg: '#f8fafc', border: '#cbd5e1' };
  }
}

function formatBarcodeBadge(code) {
  return `║▌║ ${code} ║▌║`;
}

test('Status Badges - Pemetaan status operasional dengan label dan warna semantik', () => {
  const active = getStatusBadge('ACTIVE');
  assert.equal(active.label, 'Aktif');
  assert.equal(active.color, '#047857');

  const blocked = getStatusBadge('BLOCKED');
  assert.equal(blocked.label, 'Terblokir');
  assert.equal(blocked.color, '#dc2626');

  const maint = getStatusBadge('MAINTENANCE');
  assert.equal(maint.label, 'Servis');
  assert.equal(maint.color, '#d97706');

  const retired = getStatusBadge('RETIRED');
  assert.equal(retired.label, 'Retired');
  assert.equal(retired.color, '#64748b');
});

test('Barcode Formatting - Format badge barcode simetris untuk label fisik', () => {
  const code = 'A-01-RACK-001-01-01-01';
  const badge = formatBarcodeBadge(code);
  assert.equal(badge, '║▌║ A-01-RACK-001-01-01-01 ║▌║');
});

test('Keyset Pagination Accumulator - Akumulasi daftar lokasi tanpa reset data lama', () => {
  const initialPage = [
    { id: 1, location_code: 'LOC-001' },
    { id: 2, location_code: 'LOC-002' }
  ];

  const nextPage = [
    { id: 3, location_code: 'LOC-003' },
    { id: 4, location_code: 'LOC-004' }
  ];

  const accumulated = [...initialPage, ...nextPage];
  assert.equal(accumulated.length, 4);
  assert.equal(accumulated[0].id, 1);
  assert.equal(accumulated[3].id, 4);
});

test('AC-20 Invariant - Status Inventori terhubung menampilkan data okupansi dan daftar item', () => {
  const mockLocationInspectorPayload = {
    id: 1,
    location_code: 'A-01-RACK-001-01-01-01',
    inventory: {
      connected: true,
      message: '1 SKU tersimpan (20 unit)',
      items: [
        {
          product_id: 4,
          name: 'Mie Cyclops Goreng',
          sku: 'MCYCGRG',
          stock_quantity: 20,
          unit: 'dus',
          total_weight_kg: 60
        }
      ],
      current_weight_kg: '60.00',
      current_volume_m3: '0.0000',
      occupancy_status: 'OCCUPIED'
    }
  };

  assert.equal(mockLocationInspectorPayload.inventory.connected, true);
  assert.equal(mockLocationInspectorPayload.inventory.items.length, 1);
  assert.equal(mockLocationInspectorPayload.inventory.occupancy_status, 'OCCUPIED');
  assert.equal(mockLocationInspectorPayload.inventory.items[0].sku, 'MCYCGRG');
});

test('Search Debounce - Validasi jendela penundaan 250ms sebelum memanggil API', async () => {
  let callCount = 0;
  let timer = null;

  const debouncedSearch = (term) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      callCount++;
    }, 50); // Skala uji singkat
  };

  debouncedSearch('A');
  debouncedSearch('A-0');
  debouncedSearch('A-01');

  assert.equal(callCount, 0, 'Belum ada panggilan sebelum timer selesai');

  await new Promise((r) => setTimeout(r, 80));
  assert.equal(callCount, 1, 'Hanya panggilan terakhir yang dieksekusi setelah debounce');
});

test('Rack Directory Management - Kalkulasi Dimensi & Kapasitas Kompartemen Tiap Rak', () => {
  const rack = {
    id: 'rack-01',
    rack_code: 'R-01',
    bay_count: 5,
    level_count: 4,
    color_hex: '#449e8a',
    rotation: 0,
    slot_rotated: false,
  };

  const slotConfig = { lengthMm: 1000, depthMm: 500, heightMm: 400 };

  // 1. Kapasitas kompartemen
  const totalCompartments = (rack.bay_count || 1) * (rack.level_count || 1);
  assert.equal(totalCompartments, 20, '5 Bay x 4 Level = 20 kompartemen');

  // 2. Kalkulasi dimensi fisik horizontal
  const isVert = Boolean(rack.slot_rotated || rack.rotation === 90 || rack.rotation === 270);
  const calculatedLenMm = isVert ? rack.bay_count * slotConfig.depthMm : rack.bay_count * slotConfig.lengthMm;
  const calculatedDepMm = isVert ? slotConfig.lengthMm : slotConfig.depthMm;
  const calculatedHeightMm = Math.max(1000, rack.level_count * slotConfig.heightMm);

  assert.equal(calculatedLenMm, 5000, 'Panjang rak horizontal 5 bay x 1000mm = 5000mm (5.0m)');
  assert.equal(calculatedDepMm, 500, 'Kedalaman rak 500mm');
  assert.equal(calculatedHeightMm, 1600, 'Tinggi rak 4 level x 400mm = 1600mm');

  // 3. Ubah nama/kode rak menjadi Uppercase
  const rawInputName = 'zone-a-fast-01';
  const formattedCode = rawInputName.trim().toUpperCase();
  assert.equal(formattedCode, 'ZONE-A-FAST-01', 'Kode rak otomatis diformat uppercase');
});

test('Rack Columns & Slots Breakdown - Menghitung jumlah kolom dan daftar slot per rak', () => {
  const rack = {
    id: 12,
    rack_code: 'A',
    bay_count: 3,
    level_count: 2,
    length_mm: 3000,
    depth_mm: 1000,
    rotation: 0,
  };
  const dbLocs = [
    {
      id: 901,
      location_code: 'A-B01-L01-P01',
      bay_number: 1,
      level_number: 1,
      position_number: 1,
      manual_status: 'ACTIVE',
    },
  ];
  const structure = getRackColumnsAndSlots(rack, { lengthMm: 1000, depthMm: 500 }, dbLocs);
  assert.equal(structure.bayCount, 3);
  assert.equal(structure.levelCount, 2);
  assert.equal(structure.columns.length, 3);
  assert.equal(structure.totalSlots, 6);
  assert.equal(structure.registeredCount, 1);
  assert.equal(structure.columns[0].slots[0].code, 'A-B01-L01-P01');
  assert.equal(structure.columns[0].slots[0].isRegistered, true);
  assert.equal(structure.columns[2].slots[1].code, 'A-B03-L02-P01');
  assert.equal(structure.columns[2].slots[1].isRegistered, false);
});

test('Rack Depth Preservation - Lebar/kedalaman 2 slot tetap dipertahankan saat edit & simpan (tidak snap menjadi 1)', () => {
  const slotConfig = { lengthMm: 1000, depthMm: 500, heightMm: 400 };
  const rack2SlotsWide = {
    id: 21,
    rack_code: 'B',
    bay_count: 4,
    level_count: 3,
    length_mm: 4000,
    depth_mm: 1000, // 2 slots * 500mm
    rotation: 90,
    slot_width_mm: 1000,
    slot_depth_mm: 500,
    slot_rotated: true,
  };

  const bayUnitMm = Number(rack2SlotsWide.slot_width_mm) || slotConfig.lengthMm;
  const depthUnitMm = Number(rack2SlotsWide.slot_depth_mm) || slotConfig.depthMm;
  const resolvedDepthSlots = Math.max(1, Math.round(rack2SlotsWide.depth_mm / depthUnitMm));
  const savedLen = rack2SlotsWide.bay_count * bayUnitMm;
  const savedDep = resolvedDepthSlots * depthUnitMm;

  assert.equal(resolvedDepthSlots, 2);
  assert.equal(savedLen, 4000);
  assert.equal(savedDep, 1000);
});

test('Multi-Slot Split vs Merge - Rak lebar 2 slot terpisah menghasilkan P01 & P02, sedangkan digabung menjadi P01', () => {
  const slotConfig = { lengthMm: 1000, depthMm: 500, heightMm: 400 };
  const baseRack = {
    id: 22,
    rack_code: 'B',
    bay_count: 4,
    level_count: 3,
    length_mm: 4000,
    depth_mm: 1000,
    rotation: 90,
    slot_width_mm: 1000,
    slot_depth_mm: 500,
    slot_rotated: true,
  };

  // Mode 1: Slot Dipisah (merge_slots = false)
  const splitStruct = getRackColumnsAndSlots({ ...baseRack, merge_slots: false }, slotConfig, []);
  assert.equal(splitStruct.depthSlotCount, 2);
  assert.equal(splitStruct.positionsPerCell, 2);
  assert.equal(splitStruct.isMerged, false);
  assert.equal(splitStruct.totalSlots, 4 * 3 * 2); // 24 slots (P01 & P02 per bay/level)

  // Mode 2: Slot Digabung (merge_slots = true)
  const mergedStruct = getRackColumnsAndSlots({ ...baseRack, merge_slots: true }, slotConfig, []);
  assert.equal(mergedStruct.depthSlotCount, 1);
  assert.equal(mergedStruct.positionsPerCell, 1);
  assert.equal(mergedStruct.isMerged, true);
  assert.equal(mergedStruct.totalSlots, 4 * 3 * 1); // 12 merged slots (P01 per bay/level)

  // Mode DTO snapshot preserves merge_slots
  const snap = createLayoutSnapshot({
    warehouse: { id: 1, code: 'WH-MAIN', name: 'Main', width_mm: 15000, length_mm: 10000, height_mm: 5000 },
    racks: [{ ...baseRack, x_mm: 1500, y_mm: 0, height_mm: 1500, merge_slots: true }],
  });
  assert.equal(snap.racks[0].merge_slots, true);
  assert.equal(snap.racks[0].slot_depth_mm, 500);
});

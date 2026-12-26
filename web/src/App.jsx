import React, { useEffect, useState, useRef, useCallback } from 'react';
import { typeOf, withProductTypes, cleanText } from './utils/productTypes.js';
import {
  authApi,
  productsApi,
  transactionsApi,
  purchaseOrdersApi,
  categoriesApi,
  suppliersApi,
  buyersApi,
  locationsApi,
  inboundApi,
  outboundApi,
  auditLogsApi,
  uploadApi,
  usersApi,
  warehouseLayoutApi,
  settingsApi,
  getUser,
  getToken,
  isTokenExpired,
  setAuthSession,
  clearAuthSession,
} from './utils/api.js';
import { stockStatus, isActiveInventoryItem, inventorySeed, movementSeed } from './data/inventory.js';
import Landing from './pages/Landing.jsx';
import SignUp from './pages/SignUp.jsx';
import SignIn from './pages/SignIn.jsx';
import WarehouseSetup from './pages/WarehouseSetup.jsx';
import SecuritySetup from './pages/SecuritySetup.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import ResetLinkSent from './pages/ResetLinkSent.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import PasswordUpdated from './pages/PasswordUpdated.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Inventory from './pages/Inventory.jsx';
import Inbound from './pages/Inbound.jsx';
import Outbound from './pages/Outbound.jsx';
import AIInsight from './pages/AIInsight.jsx';
import PurchaseOrders from './pages/PurchaseOrders.jsx';
import Reports from './pages/Reports.jsx';
import AuditTrail from './pages/AuditTrail.jsx';
import Suppliers from './pages/Suppliers.jsx';
import Buyers from './pages/Buyers.jsx';
import StockMovementReports from './pages/StockMovementReports.jsx';
import StaffManagement from './pages/StaffManagement.jsx';
import Settings from './pages/Settings.jsx';
import SessionVerification from './components/SessionVerification.jsx';
import AIChatbotWidget from './components/AIChatbotWidget.jsx';
import { HeaderNotificationContext } from './components/WarehouseHeader.jsx';
import { getPublicTheme } from './utils/publicTheme.js';

class LayoutErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error('[WAREHOUSE LAYOUT ERROR]', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="warehouse-layout-container" style={{ padding: '3rem', textAlign: 'center' }}>
          <div className="layout-state-banner">
            <div style={{ color: '#dc2626', fontSize: '2.5rem', marginBottom: 16 }}>⚠️</div>
            <h2 style={{ margin: '0 0 12px 0', color: '#191d17' }}>Terjadi Kendala Memuat Layout</h2>
            <p style={{ color: '#737b6c', marginBottom: 24, maxWidth: 480, margin: '0 auto 24px auto' }}>
              {this.state.error?.message || 'Gagal merender denah warehouse layout.'}
            </p>
            <div style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
              <button
                className="inbound-primary"
                onClick={() => this.setState({ hasError: false, error: null })}
              >
                Coba Lagi
              </button>
              <button
                className="inbound-secondary"
                onClick={this.props.onBack}
              >
                Kembali ke Dashboard
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const WarehouseLayoutPage = React.lazy(() => import('./features/warehouse-layout/pages/WarehouseLayoutPage.jsx'));

import { staffSeed, staffRoles } from './data/staff.js';
import { defaultPreferences, validateStaff, validateProfile, strongPassword } from './utils/staffSettings.js';
import './styles/staffSettings.css';

import { supplierSeed } from './data/suppliers.js';
import { auditSeed, newAuditEvent } from './utils/auditTrail.js';
import { receivePurchaseOrder, revisePurchaseOrder, recordPOReceipt, poReceivingTotals } from './utils/purchaseOrderReceiving.js';
import { purchaseOrderSeed } from './data/purchaseOrders.js';
import { decidePurchaseOrder, createPurchaseOrder } from './utils/purchaseOrders.js';
import { newFulfillmentDraft, validatePicked, validatePacked, shipOutbound } from './utils/outboundFulfillment.js';
import { outboundSeed, readyToShipDraftSeed, packingDraftSeed } from './data/outbound.js';
import { resolveOutboundIssue } from './utils/outboundIssues.js';
import { createOutboundRecord, validateOutboundItems } from './utils/outbound.js';
import { rackSeed } from './data/receiving.js';
import { receiveShipment, inspectionSummary } from './utils/receiving.js';
import { inboundIssueSeed } from './data/inboundIssues.js';
import { resolveInboundIssue } from './utils/inboundIssues.js';
import { completedReceivingSeed } from './data/completedReceiving.js';
import { inboundSeed } from './data/inbound.js';

const ROUTE_PATH_MAP = {
  landing: '/',
  dashboard: '/dashboard',
  'warehouse-layout': '/warehouse-layout',
  inbound: '/inbound',
  outbound: '/outbound',
  inventory: '/inventory',
  'purchase-orders': '/purchase-orders',
  suppliers: '/suppliers',
  buyers: '/buyers',
  reports: '/reports',
  'movement-reports': '/movement-reports',
  'ai-insight': '/ai-insight',
  'audit-trail': '/audit-trail',
  'staff-management': '/staff-management',
  settings: '/settings',
  'settings-profile': '/settings-profile',
  signin: '/signin',
  manager: '/signup',
  warehouse: '/warehouse-setup',
  security: '/security-setup',
  forgot: '/forgot-password',
  'reset-link-sent': '/reset-link-sent',
  'reset-password': '/reset-password',
  'password-updated': '/password-updated',
  'manager-verification': '/verification',
};

const PATH_ROUTE_MAP = {
  '/': 'landing',
  '/landing': 'landing',
  '/dashboard': 'dashboard',
  '/warehouse-layout': 'warehouse-layout',
  '/inbound': 'inbound',
  '/outbound': 'outbound',
  '/inventory': 'inventory',
  '/purchase-orders': 'purchase-orders',
  '/suppliers': 'suppliers',
  '/buyers': 'buyers',
  '/reports': 'reports',
  '/movement-reports': 'movement-reports',
  '/ai-insight': 'ai-insight',
  '/audit-trail': 'audit-trail',
  '/staff-management': 'staff-management',
  '/settings': 'settings',
  '/settings-profile': 'settings-profile',
  '/signin': 'signin',
  '/login': 'signin',
  '/signup': 'manager',
  '/warehouse-setup': 'warehouse',
  '/security-setup': 'security',
  '/forgot-password': 'forgot',
  '/reset-link-sent': 'reset-link-sent',
  '/reset-password': 'reset-password',
  '/password-updated': 'password-updated',
  '/verification': 'manager-verification',
};

const AUTH_STEPS = [
  'landing',
  'signin',
  'manager',
  'warehouse',
  'security',
  'forgot',
  'reset-link-sent',
  'reset-password',
  'password-updated',
  'manager-verification',
];

function getValidSessionUser() {
  const user = getUser();
  const token = getToken();
  if (!user || !token || isTokenExpired(token) || user.role !== 'manager') {
    clearAuthSession();
    return null;
  }
  return user;
}

function mapSessionManager(user) {
  if (!user) return null;
  const fullName = user.name || user.fullName || 'Manager';
  const jobTitle = user.jobTitle || user.role_title || (user.role === 'manager' ? 'Warehouse Manager' : 'Staff');
  return {
    id: user.id,
    fullName,
    name: fullName,
    username: user.username || '',
    email: user.email || '',
    phone: user.phone || '',
    jobTitle,
    role_title: jobTitle,
    role: user.role,
    photo: user.photo || null,
    warehouse: user.warehouse || '',
  };
}

export default function App() {
  const [step, setStep] = useState(() => {
    const user = getValidSessionUser();
    const currentPath = typeof window !== 'undefined' ? window.location.pathname.replace(/\/+$/, '') || '/' : '/';
    const target = PATH_ROUTE_MAP[currentPath];
    if (!user) {
      if (['landing', 'signin', 'manager', 'warehouse', 'security', 'forgot', 'reset-link-sent', 'reset-password', 'password-updated'].includes(target)) {
        return target;
      }
      return 'landing';
    }
    if (target === 'landing') {
      return 'landing';
    }
    if (target && target !== 'signin') {
      return target === 'settings-profile' ? 'settings' : target;
    }
    return 'dashboard';
  });
  const stepRef = useRef(step);
  const isSyncingRef = useRef(false);
  const lastSyncAtRef = useRef(0);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);
  const [manager, setManager] = useState(() => mapSessionManager(getValidSessionUser()));
  const [warehouse, setWarehouse] = useState(null);
  const [warehouseLayout, setWarehouseLayout] = useState(null);
  const [security, setSecurity] = useState(null);
  const [loginEmail, setLoginEmail] = useState('');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [resetExpiresAt, setResetExpiresAt] = useState(0);
  const [devResetUrl, setDevResetUrl] = useState('');
  const [resetToken, setResetToken] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('token') || '';
  });

  const [inventoryRequest, setInventoryRequest] = useState(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const sku = params.get('sku');
    return sku ? { sku, kind: 'report' } : null;
  });
  const [inboundRequest, setInboundRequest] = useState(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('id') || params.get('inbound') || null;
  });
  const [outboundRequest, setOutboundRequest] = useState(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('outbound') || (window.location.pathname === '/outbound' ? params.get('id') : null) || null;
  });
  const [poRequest, setPoRequest] = useState(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('po') || params.get('orderId') || null;
  });
  const [supplierRequest, setSupplierRequest] = useState(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('supplier') || params.get('supplierId') || null;
  });
  const [buyerRequest, setBuyerRequest] = useState(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('buyer') || params.get('buyerId') || null;
  });
  const [poSupplierRequest, setPoSupplierRequest] = useState(null);
  const [poDraftRequest, setPoDraftRequest] = useState(null);
  const [reportOrigin, setReportOrigin] = useState(null);

  const [staffAccounts, setStaffAccounts] = useState([]);
  const [preferences, setPreferences] = useState(() => structuredClone(defaultPreferences));
  const [staffRequest, setStaffRequest] = useState(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('staffId') || null;
  });
  const [settingsView, setSettingsView] = useState('home');
  const [managementVisit, setManagementVisit] = useState(0);
  const [warehouseDirectory, setWarehouseDirectory] = useState([
    { warehouseName: 'Main Warehouse', warehouseCode: 'WH-01', city: 'Malang' },
  ]);
  const [otherSessions, setOtherSessions] = useState([]);
  const [passwordChangedAt, setPasswordChangedAt] = useState(null);
  const [sessionStartedAt, setSessionStartedAt] = useState(() => new Date().toISOString());
  const failedSignIns = useRef({});

  const [inventoryItems, setInventoryItems] = useState([]);
  const [movements, setMovements] = useState([]);
  const [reportReference, setReportReference] = useState(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('ref') || params.get('reference') || null;
  });
  const [reportSku, setReportSku] = useState(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('sku') || null;
  });
  const [shipments, setShipments] = useState([]);
  const [poOrders, setPoOrders] = useState([]);
  const [outboundShipments, setOutboundShipments] = useState([]);
  const [outboundDrafts, setOutboundDrafts] = useState({});
  const [racks, setRacks] = useState(() => rackSeed.map((rack) => ({ ...rack })));
  const [receivingDrafts, setReceivingDrafts] = useState({});
  const [suppliersList, setSuppliersList] = useState([]);
  const [buyersList, setBuyersList] = useState([]);
  const [auditEvents, setAuditEvents] = useState([]);
  const [auditStatus, setAuditStatus] = useState({ loading: false, error: '' });

  const effectiveManager = {
    fullName: manager?.fullName || manager?.name || 'Manager',
    email: manager?.email || '',
    phone: manager?.phone || '',
    jobTitle: manager?.jobTitle || manager?.role_title || (manager?.role === 'manager' ? 'Warehouse Manager' : 'Staff'),
    ...manager,
  };

  const matchedWarehouseDir = warehouseDirectory.find((row) => row.warehouseName === preferences.warehouse.name);
  const effectiveWarehouse = {
    organization: warehouse?.organization || '',
    warehouseName: warehouse?.warehouseName || 'Main Warehouse',
    warehouseCode: warehouse?.warehouseCode || 'WH-01',
    city: warehouse?.city || '',
    ...warehouse,
    ...matchedWarehouseDir,
    ...(warehouseLayout
      ? {
          layout: warehouseLayout,
          id: warehouseLayout?.warehouse?.id ?? matchedWarehouseDir?.id ?? warehouse?.id,
        }
      : {}),
  };
  const activeWarehouseMetaRef = useRef({
    warehouseName: effectiveWarehouse.warehouseName,
    warehouseCode: effectiveWarehouse.warehouseCode,
  });
  activeWarehouseMetaRef.current = {
    warehouseName: effectiveWarehouse.warehouseName,
    warehouseCode: effectiveWarehouse.warehouseCode,
  };

  const assignedWarehouses = [...new Set(warehouseDirectory.map((row) => row.warehouseName))];
  const sortedRacks = [...racks].sort((a, b) =>
    preferences.warehouse?.rackSort === 'asc' ? a.id.localeCompare(b.id) : b.id.localeCompare(a.id)
  );

  const isAuthenticatedSession = Boolean(manager && !AUTH_STEPS.includes(step));

  // Theme support — syncs public/auth pages with susuno_landing_theme and authenticated pages with user preference
  useEffect(() => {
    if (!isAuthenticatedSession) {
      document.documentElement.dataset.susunoTheme = getPublicTheme();
      return;
    }
    document.documentElement.dataset.susunoTheme =
      preferences.appearance.theme === 'dark' ? 'dark' : 'light';
  }, [isAuthenticatedSession, preferences.appearance.theme, step]);

  // Idle session timeout
  useEffect(() => {
    if (!isAuthenticatedSession) return;
    let timer;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => signOut('idle'), (preferences.security?.idleMinutes || 30) * 60000);
    };
    arm();
    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((name) => window.addEventListener(name, arm, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, arm));
    };
  }, [isAuthenticatedSession, preferences.security?.idleMinutes]);

  // Synchronize browser URL (HTML5 History API) with back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
      const target = PATH_ROUTE_MAP[currentPath];
      const params = new URLSearchParams(window.location.search);

      if (target) {
        if (!getValidSessionUser() && !AUTH_STEPS.includes(target)) {
          setStep('landing');
        } else if (target === 'settings-profile') {
          setSettingsView('profile');
          setStep('settings');
        } else {
          setStep(target);
        }
      }

      const inbId = params.get('id') || params.get('inbound');
      setInboundRequest(target === 'inbound' ? (inbId || null) : null);

      const outbId = params.get('outbound') || (target === 'outbound' ? params.get('id') : null);
      setOutboundRequest(outbId || null);

      const poId = params.get('po') || params.get('orderId');
      setPoRequest(poId || null);

      const sku = params.get('sku');
      setInventoryRequest(sku ? { sku, kind: 'report' } : null);

      const staffId = params.get('staffId');
      setStaffRequest(staffId || null);

      const sup = params.get('supplier') || params.get('supplierId');
      setSupplierRequest(sup || null);

      const buyer = params.get('buyer') || params.get('buyerId');
      setBuyerRequest(buyer || null);

      setReportSku(params.get('sku') || null);
      setReportReference(params.get('ref') || params.get('reference') || null);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Keep browser address bar URL in sync with active step & query parameters
  useEffect(() => {
    const expectedPath = ROUTE_PATH_MAP[step] || (step === 'dashboard' ? '/dashboard' : `/${step}`);
    const searchParams = new URLSearchParams();

    if (step === 'inbound' && inboundRequest) {
      searchParams.set('id', inboundRequest);
    } else if (step === 'outbound' && outboundRequest) {
      searchParams.set('id', outboundRequest);
    } else if (step === 'purchase-orders' && poRequest) {
      searchParams.set('po', poRequest);
    } else if (step === 'inventory' && inventoryRequest?.sku) {
      searchParams.set('sku', inventoryRequest.sku);
    } else if (step === 'staff-management' && staffRequest) {
      searchParams.set('staffId', staffRequest);
    } else if (step === 'suppliers' && supplierRequest) {
      searchParams.set('supplier', supplierRequest);
    } else if (step === 'buyers' && buyerRequest) {
      searchParams.set('buyer', buyerRequest);
    } else if (step === 'movement-reports') {
      if (reportSku && reportSku !== 'all') searchParams.set('sku', reportSku);
      if (reportReference) searchParams.set('ref', reportReference);
    }

    const query = searchParams.toString();
    const fullExpectedUrl = query ? `${expectedPath}?${query}` : expectedPath;
    const currentFullUrl = window.location.pathname + (window.location.search || '');

    if (currentFullUrl !== fullExpectedUrl && !(step === 'dashboard' && window.location.pathname === '/' && !query)) {
      window.history.pushState(null, '', fullExpectedUrl);
    }
  }, [step, inboundRequest, outboundRequest, poRequest, inventoryRequest, staffRequest, supplierRequest, reportSku, reportReference]);

  function logEvent(values) {
    const evt = newAuditEvent({
      user: effectiveManager.fullName,
      warehouse: effectiveWarehouse.warehouseName,
      ...values,
    });
    setAuditEvents((current) => [evt, ...current]);
  }

  function auditExport(module) {
    return (values) => logEvent({ module, ...values });
  }

  function openAuditReference(event) {
    const ref = String(event.reference || '').trim();
    const numericId = ref.startsWith('#') ? Number(ref.slice(1)) : Number(ref);
    const staffMatch = staffAccounts.find((row) => String(row.id) === ref || `#${row.id}` === ref || (!Number.isNaN(numericId) && Number(row.id) === numericId));
    if (staffMatch && (!event.table_affected || event.table_affected === 'users')) {
      setStaffRequest(staffMatch.id);
      setStep('staff-management');
      return true;
    }
    const poMatch = poOrders.find((row) => row.id === ref || row.backendId === numericId);
    if (poMatch) {
      setPoRequest(poMatch.id);
      setStep('purchase-orders');
      return true;
    }
    const inbMatch = shipments.find((row) => row.id === ref || row.backendId === numericId);
    if (inbMatch) {
      setInboundRequest(inbMatch.id);
      setStep('inbound');
      return true;
    }
    const outMatch = outboundShipments.find((row) => row.id === ref || row.backendId === numericId);
    if (outMatch) {
      setOutboundRequest(outMatch.id);
      setStep('outbound');
      return true;
    }
    const supMatch = suppliersList.find((row) => row.name === ref || (!Number.isNaN(numericId) && Number(row.id) === numericId));
    if (supMatch && event.table_affected === 'suppliers') {
      setSupplierRequest(supMatch.id);
      setStep('suppliers');
      return true;
    }
    const buyMatch = buyersList.find((row) => row.name === ref || (!Number.isNaN(numericId) && Number(row.id) === numericId));
    if (buyMatch && event.table_affected === 'buyers') {
      setBuyerRequest(buyMatch.id);
      setStep('buyers');
      return true;
    }
    if (event.table_affected === 'racks' || event.table_affected === 'warehouses' || event.table_affected === 'zones') {
      setStep('warehouse-layout');
      return true;
    }
    if (event.table_affected === 'shifts') {
      setStep('staff-management');
      return true;
    }
    if (inventoryItems.some((row) => row.sku === ref || (!Number.isNaN(numericId) && Number(row.id) === numericId))) {
      const found = inventoryItems.find((row) => row.sku === ref || (!Number.isNaN(numericId) && Number(row.id) === numericId));
      setInventoryRequest({ sku: found.sku, kind: 'report' });
      setStep('inventory');
      return true;
    }
    return false;
  }

  function navigatePage(next, params) {
    let target = next;
    if (target === 'Dashboard') target = 'dashboard';
    if (target === 'Warehouse Layout' || target === 'Layout' || target === 'warehouse-layout') target = 'warehouse-layout';
    if (target === 'Inventory') target = 'inventory';
    if (target === 'Inbound') target = 'inbound';
    if (target === 'Outbound') target = 'outbound';
    if (target === 'AI Insight') target = 'ai-insight';
    if (target === 'Purchase Orders') target = 'purchase-orders';
    if (target === 'Suppliers') target = 'suppliers';
    if (target === 'Buyers') target = 'buyers';
    if (target === 'Reports') target = 'reports';
    if (target === 'Audit Trail') target = 'audit-trail';
    if (target === 'Staff Management') target = 'staff-management';
    if (target === 'Settings') target = 'settings';

    if (['settings', 'settings-profile', 'staff-management'].includes(target)) {
      setManagementVisit((value) => value + 1);
    }
    setInventoryRequest(params?.sku ? { sku: params.sku, kind: params.kind || 'report' } : null);
    setInboundRequest(target === 'inbound' ? (params?.id || params?.inboundId || null) : null);
    setOutboundRequest(target === 'outbound' ? (params?.id || params?.outboundId || null) : null);
    setPoRequest(params?.orderId || params?.po || null);
    setPoSupplierRequest(params?.supplier || null);
    setSupplierRequest(params?.supplier || params?.supplierId || null);
    setBuyerRequest(params?.buyer || params?.buyerId || null);
    setReportOrigin(params?.origin || null);
    setStaffRequest(params?.staffId || null);
    setSettingsView(target === 'settings-profile' ? 'profile' : params?.view || 'home');
    const finalStep = target === 'settings-profile' ? 'settings' : target;
    setStep(finalStep);

    const expectedPath = ROUTE_PATH_MAP[target] || ROUTE_PATH_MAP[finalStep] || `/${finalStep}`;
    if (window.location.pathname !== expectedPath) {
      window.history.pushState(null, '', expectedPath);
    }
  }

  async function openPOInbound(po) {
    let existing = shipments.find((row) => row.po === po && !row.receivingCompleted && row.status !== 'Received');
    if (!existing) {
      const order = poOrders.find((row) => row.id === po);
      if (order) {
        const nextNum = Math.max(1000, ...shipments.map((row) => Number(String(row.id).replace('INB-', '')) || 0)) + 1;
        const generatedInbId = `INB-${nextNum}`;
        const autoShipment = {
          id: generatedInbId,
          po: order.id,
          supplier: order.supplier,
          status: 'Scheduled',
          date: order.expected || new Date().toISOString().slice(0, 10),
          time: order.expectedTime || '09:00',
          dock: 'D-01',
          staff: effectiveManager.fullName,
          carrier: order.delivery?.carrier || 'Supplier Logistics',
          reference: order.reference || '',
          items: order.products?.length || 1,
          units: order.products?.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0) || 0,
          products: (order.products || []).map((p) => ({ ...p })),
          warehouse: order.deliverTo?.split(' · ')[0] || effectiveWarehouse.warehouseName || 'Main Warehouse',
          source: 'Purchase Orders',
          scheduledAt: new Date().toISOString(),
          scheduledBy: effectiveManager.fullName,
        };

        if (order.backendId) {
          try {
            const res = await inboundApi.create({
              inbound_number: generatedInbId,
              purchase_order_id: order.backendId,
              po_number: order.id,
              supplier_id: order.supplier_id || null,
              supplier_name: order.supplier,
              scheduled_date: autoShipment.date,
              scheduled_time: autoShipment.time,
              dock: autoShipment.dock,
              assigned_staff: autoShipment.staff,
              carrier: autoShipment.carrier,
              reference: autoShipment.reference,
              units: autoShipment.units,
              items_count: autoShipment.items,
              items: (order.products || []).map((p) => {
                const invItem = inventoryItems.find((it) => it.sku === (p.code || p.sku));
                return {
                  product_id: invItem?.id || p.id || 1,
                  quantity: Number(p.quantity) || 1,
                  notes: `Item from PO ${order.id}`,
                };
              }),
            });
            if (res?.success && res.data?.shipmentId) {
              autoShipment.backendId = res.data.shipmentId;
            }
            await loadRemoteData();
          } catch (inbErr) {
            console.warn('Failed to sync openPOInbound to backend:', inbErr);
          }
        }

        existing = autoShipment;
        setShipments((curr) => {
          if (curr.some((s) => s.id === existing.id || (existing.backendId && s.backendId === existing.backendId))) {
            return curr;
          }
          return [existing, ...curr];
        });
      }
    }
    setInboundRequest(existing ? existing.id : null);
    setStep('inbound');
  }

  async function receivePO(id) {
    // Alur penerimaan wajib melalui Inbound Dock Inspection (Mobile Staf) & ACC Manager (AGENTS.md §3)
    await openPOInbound(id);
    return { redirectedToInbound: true };
  }

  function revisePO(id, values) {
    const result = revisePurchaseOrder(
      poOrders.find((row) => row.id === id),
      values,
      effectiveManager.fullName,
      new Date().toISOString()
    );
    if (!result.error) {
      setPoOrders((current) => current.map((row) => (row.id === id ? result.order : row)));
      logEvent({
        module: 'Purchase Orders',
        action: 'Delivery updated',
        reference: id,
        status: 'Updated',
        details: values.notes,
        changes: [
          { field: 'Expected date', before: poOrders.find((row) => row.id === id)?.expected, after: result.order.expected },
          { field: 'PO status', before: poOrders.find((row) => row.id === id)?.status, after: result.order.status },
        ],
      });

      // Sinkronisasi revisi tanggal & status ke backend
      const matchedPO = poOrders.find((row) => row.id === id);
      if (matchedPO?.backendId) {
        purchaseOrdersApi
          .update(matchedPO.backendId, {
            expected_date: result.order.expected,
            status: result.order.status.toLowerCase(),
            notes: values.notes || matchedPO.notes,
          })
          .catch((err) => console.error('Failed to sync PO revision:', err));
      }
    }
    return result;
  }

  function reviewInsight(request) {
    if (!inventoryItems.some((item) => isActiveInventoryItem(item) && item.sku === request.sku)) return;
    setInventoryRequest(request);
    setStep('inventory');
  }

  function createPOFromInsight(prefill) {
    if (!prefill) return;
    setPoDraftRequest(prefill);
    setStep('purchase-orders');
  }

  function mapRemoteProduct(p) {
    const hasLocation = Boolean(p.location_id && p.location_id > 0);
    const hasStock = Number(p.stock_quantity) > 0;
    const hasStockInTx = Number(p.total_stock_in) > 0;
    const isPendingInbound = Boolean(p.pending_inbound_count && p.pending_inbound_count > 0);

    const inInventory = isPendingInbound && !hasStock && !hasStockInTx
      ? false
      : (p.is_in_inventory !== undefined
          ? Boolean(p.is_in_inventory)
          : (hasStock || hasStockInTx || hasLocation));

    const current = Number(p.stock_quantity) || 0;
    const reorder = Number(p.reorder_level) > 0 ? Number(p.reorder_level) : 15;
    const costVal = Number(p.cost_price ?? p.price) || 0;

    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category_name || 'General',
      category_id: p.category_id,
      current,
      reorder,
      unit: p.unit || 'pcs',
      weight: p.weight !== null && p.weight !== undefined ? Number(p.weight) : null,
      weight_unit: p.weight_unit || 'kg',
      price: Number(p.price) || 0,
      cost_price: costVal,
      unitCost: costVal,
      costCurrency: 'IDR',
      rack: (() => {
        const multiRacks = p.rack_counts && typeof p.rack_counts === 'object'
          ? Object.keys(p.rack_counts).filter((k) => Number(p.rack_counts[k]) > 0)
          : [];
        return multiRacks.length > 0
          ? multiRacks.join(', ')
          : (p.zone_location || p.location_code || (hasLocation ? 'A-01' : 'Unassigned'));
      })(),
      rack_counts: p.rack_counts || {},
      zone: p.zone || (hasLocation ? 'Zone A' : 'Pending Placement'),
      location_id: p.location_id,
      image_url: p.image_url || null,
      description: p.description || '',
      notes: p.description || '',
      status: stockStatus({ current, reorder }),
      warehouse: activeWarehouseMetaRef.current?.warehouseName || 'Main Warehouse',
      supplier: p.supplier_name || 'Warehouse Partner',
      supplier_id: p.supplier_id,
      updated: p.updated_at || p.created_at || new Date().toISOString(),
      barcode: p.barcode || p.code || ('899' + String(p.id).padStart(9, '0')),
      is_in_inventory: inInventory,
      pending_inbound: isPendingInbound || (!inInventory && !hasStock),
    };
  }

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  useEffect(() => {
    const user = getValidSessionUser();
    if (user) {
      setManager(mapSessionManager(user));
    }
  }, []);

  const loadRemoteData = useCallback(async ({ background = false } = {}) => {
    if (background && isSyncingRef.current) return;
    isSyncingRef.current = true;
    try {
      const currentStep = stepRef.current;
      const shouldLoadAudit = !background || currentStep === 'audit-trail' || currentStep === 'dashboard';
      const shouldLoadLayout = !background || currentStep === 'warehouse-layout' || currentStep === 'dashboard';

      if (shouldLoadAudit) {
        setAuditStatus((prev) => (prev.loading ? prev : { ...prev, loading: true, error: '' }));
      }

      const [
        prodRes,
        txRes,
        sups,
        buyers,
        pos,
        inbounds,
        outbounds,
        logsRes,
        locs,
        remoteStaff,
        whList,
        remoteSettings,
      ] = await Promise.all([
        productsApi.fetchList(),
        transactionsApi.fetchList(),
        suppliersApi.getAll(),
        buyersApi.getAll(),
        purchaseOrdersApi.getAll(),
        inboundApi.getAll(),
        outboundApi.getAll(),
        shouldLoadAudit ? auditLogsApi.fetchList() : Promise.resolve(null),
        locationsApi.getAll(),
        usersApi.getAll('staf'),
        warehouseLayoutApi.getWarehouses(),
        settingsApi.get().catch(() => null),
      ]);

      // 1. Data produk dari backend MySQL
      if (prodRes.ok) {
        const mappedProducts = prodRes.data.map(mapRemoteProduct);
        setInventoryItems((prev) => {
          if (
            background &&
            prev.length === mappedProducts.length &&
            prev.every((p, idx) => p.id === mappedProducts[idx].id && p.current === mappedProducts[idx].current && p.updated === mappedProducts[idx].updated)
          ) {
            return prev;
          }
          return mappedProducts;
        });
      }

      // 2. Riwayat pergerakan stok (transaksi)
      if (txRes.ok) {
        const mappedTx = txRes.data.map((tx, idx) => {
          const noteLower = String(tx.notes || '').toLowerCase();
          let moveType = tx.type === 'in' ? 'Inbound received' : 'Outbound shipped';
          if (noteLower.includes('barang rusak') || noteLower.includes('damaged')) {
            moveType = 'Inbound damaged';
          } else if (noteLower.includes('opname') || noteLower.includes('adjustment') || noteLower.includes('penyesuaian')) {
            moveType = 'Stock adjustment';
          } else if (noteLower.includes('putaway') || noteLower.includes('relokasi') || noteLower.includes('transfer')) {
            moveType = 'Rack transfer';
          }
          return {
            id: tx.id || `TX-${idx + 1}`,
            date: tx.created_at || new Date().toISOString(),
            type: moveType,
            reference: tx.reference || `TX-${tx.id}`,
            sku: tx.sku || `SKU-${tx.product_id}`,
            change: tx.type === 'in' ? tx.quantity : -tx.quantity,
            rack: tx.location_code || 'Unassigned',
            user: tx.user_name || 'Staff',
            reason: tx.notes || (tx.type === 'in' ? 'Goods receipt' : 'Order dispatch'),
            after: tx.stock_after ?? tx.newStock ?? 0,
            warehouse: activeWarehouseMetaRef.current?.warehouseName || 'Main Warehouse',
          };
        });
        setMovements((prev) => {
          if (
            background &&
            prev.length === mappedTx.length &&
            prev[0]?.id === mappedTx[0]?.id &&
            prev[0]?.after === mappedTx[0]?.after &&
            prev[prev.length - 1]?.id === mappedTx[mappedTx.length - 1]?.id
          ) {
            return prev;
          }
          return mappedTx;
        });
      }

      // 3. Daftar Suppliers
      if (Array.isArray(sups)) {
        setSuppliersList((prev) => (background && prev.length === sups.length && prev[0]?.id === sups[0]?.id ? prev : sups));
      } else {
        setSuppliersList([]);
      }

      // 3b. Daftar Buyers
      if (Array.isArray(buyers)) {
        setBuyersList((prev) => (background && prev.length === buyers.length && prev[0]?.id === buyers[0]?.id ? prev : buyers));
      } else {
        setBuyersList([]);
      }

      // 4. Daftar Purchase Orders
      if (Array.isArray(pos)) {
        const currentSups = Array.isArray(sups) ? sups : [];
        const formatStatus = (s) => {
          if (!s) return 'Pending';
          const lower = s.toLowerCase();
          if (lower === 'approved') return 'Approved';
          if (lower === 'in transit' || lower === 'in_transit') return 'In Transit';
          if (lower === 'partially received' || lower === 'partially_received') return 'Partially Received';
          if (lower === 'received' || lower === 'completed') return 'Received';
          if (lower === 'rejected' || lower === 'cancelled') return 'Rejected';
          if (lower === 'overdue') return 'Overdue';
          return 'Pending';
        };

        const mappedPOs = pos.map((po) => {
          const matchedSupplier = currentSups.find((s) => s.id === po.supplier_id);
          const supplierName = po.supplier_name || matchedSupplier?.name || 'Supplier';

          const calculatedTotal = po.total_amount
            ? Number(po.total_amount)
            : Array.isArray(po.items)
            ? po.items.reduce((sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.price) || 0), 0)
            : 0;

          return {
            id: po.po_number || `PO-${String(po.id).padStart(4, '0')}`,
            po_number: po.po_number || `PO-${String(po.id).padStart(4, '0')}`,
            backendId: po.id,
            supplier_id: po.supplier_id,
            supplier: supplierName,
            status: formatStatus(po.status),
            expected: po.expected_date
              ? po.expected_date.slice(0, 10)
              : po.created_at
              ? po.created_at.slice(0, 10)
              : new Date().toISOString().slice(0, 10),
            expectedTime: po.expected_time ? String(po.expected_time).slice(0, 5) : '',
            terms: po.payment_terms || 'Net 30',
            currency: 'IDR',
            reference: po.reference || '',
            notes: po.notes || '',
            deliverTo: po.deliver_to || 'Main Warehouse',
            total: calculatedTotal,
            created: po.created_at ? po.created_at.slice(0, 10) : new Date().toISOString().slice(0, 10),
            requestedBy: po.creator_name || 'Manager',
            approvedBy: po.approver_name || null,
            approvedAt: po.approved_at || null,
            decision:
              po.status?.toLowerCase() === 'approved' || po.status?.toLowerCase() === 'rejected'
                ? {
                    status: formatStatus(po.status),
                    user: po.approver_name || 'Manager',
                    date: po.approved_at || po.updated_at || po.created_at,
                  }
                : null,
            products:
              Array.isArray(po.items) && po.items.length > 0
                ? po.items.map((it) => ({
                    code: it.sku || `SKU-${it.product_id}`,
                    name: it.product_name || `Product ${it.product_id}`,
                    quantity: it.quantity,
                    unitPrice: Number(it.price) || 0,
                    received: it.received_quantity || 0,
                  }))
                : [],
          };
        });
        setPoOrders(withProductTypes(mappedPOs, []));
      } else {
        setPoOrders([]);
      }

      // 5. Data Inbound Shipments (sudah diambil paralel di atas)
      if (Array.isArray(inbounds)) {
        const mappedInbounds = inbounds.map((inb) => {
          const matchedPO = (pos || []).find((p) =>
            p.backendId === inb.purchase_order_id ||
            p.id === inb.purchase_order_id ||
            p.id === inb.po_number ||
            p.po_number === inb.po_number ||
            (p.po_number && inb.po_number && String(p.po_number).toLowerCase() === String(inb.po_number).toLowerCase())
          );
          const matchedSup = (sups || []).find((s) => s.id === inb.supplier_id);
          const supplierName =
            inb.supplier_name_from_db ||
            inb.supplier_name ||
            matchedSup?.name ||
            matchedPO?.supplier_name ||
            'Warehouse Partner';

          // Produk untuk shipment ini: ambil dari items shipment aktual atau dari PO yang terkait
          let shipmentItemsList = [];
          if (Array.isArray(inb.items) && inb.items.length > 0) {
            shipmentItemsList = inb.items.map((it) => {
              let parsedBarcodes = [];
              if (it.barcodes) {
                try {
                  parsedBarcodes = typeof it.barcodes === 'string' ? JSON.parse(it.barcodes) : it.barcodes;
                } catch (_) {
                  parsedBarcodes = String(it.barcodes).split(',').map((s) => s.trim()).filter(Boolean);
                }
              }
              return {
                code: it.sku || it.product_sku || `SKU-${it.product_id || it.id}`,
                sku: it.sku || it.product_sku || `SKU-${it.product_id || it.id}`,
                name: it.product_name || it.name || `Product ${it.product_id || it.id}`,
                quantity: Number(it.ordered_qty || it.expected_quantity || it.quantity || 1),
                ordered: Number(it.ordered_qty || it.expected_quantity || it.quantity || 1),
                received: it.accepted_qty !== null && it.accepted_qty !== undefined ? Number(it.accepted_qty) : Number(it.received_quantity || 0),
                damaged: Number(it.damaged_qty || 0),
                rejected: Number(it.rejected_qty || 0),
                barcodes: Array.isArray(parsedBarcodes) ? parsedBarcodes : [],
                notes: it.notes || '',
                category: it.category || '',
              };
            });
          } else if (Array.isArray(matchedPO?.items) && matchedPO.items.length > 0) {
            shipmentItemsList = matchedPO.items.map((it) => ({
              code: it.sku || `SKU-${it.product_id}`,
              sku: it.sku || `SKU-${it.product_id}`,
              name: it.product_name || `Product ${it.product_id}`,
              quantity: Number(it.quantity || 1),
              ordered: Number(it.quantity || 1),
              received: Number(it.received_quantity || 0),
              damaged: 0,
              rejected: 0,
              barcodes: [],
              notes: '',
              category: '',
            }));
          } else if (Array.isArray(matchedPO?.products) && matchedPO.products.length > 0) {
            shipmentItemsList = matchedPO.products.map((p) => ({
              ...p,
              sku: p.code || p.sku,
              ordered: p.quantity,
              barcodes: p.barcodes || [],
            }));
          }

          let allShipmentBarcodes = [];
          if (inb.scanned_barcodes) {
            try {
              allShipmentBarcodes = typeof inb.scanned_barcodes === 'string' ? JSON.parse(inb.scanned_barcodes) : inb.scanned_barcodes;
            } catch (_) {}
          }

          return {
            id: inb.inbound_number || `INB-${String(inb.id).padStart(4, '0')}`,
            backendId: inb.id,
            po: inb.po_number || (matchedPO ? matchedPO.po_number || `PO-${String(matchedPO.id).padStart(4, '0')}` : 'PO-0001'),
            purchase_order_id: inb.purchase_order_id,
            supplier: supplierName,
            supplier_id: inb.supplier_id,
            status: inb.status || 'Scheduled',
            date: inb.scheduled_date ? String(inb.scheduled_date).slice(0, 10) : new Date().toISOString().slice(0, 10),
            time: inb.scheduled_time ? String(inb.scheduled_time).slice(0, 5) : '',
            arrivedAt: inb.arrived_at || inb.updated_at || null,
            startedAt: inb.started_at || null,
            inspectionCompletedAt: inb.inspection_completed_at || null,
            completedAt: inb.completed_at || null,
            dock: inb.dock || 'D-01',
            staff: inb.assigned_staff || 'Staf Dok',
            inspector: inb.inspector || inb.assigned_staff || '',
            carrier: inb.carrier || 'Logistics Partner',
            reference: inb.reference || '',
            units: Number(inb.units) || 0,
            items: shipmentItemsList.length > 0 ? shipmentItemsList.length : (Number(inb.items_count) || (matchedPO?.items?.length || 1)),
            accepted_units: Number(inb.accepted_units) || 0,
            notes: inb.notes || '',
            evidence_url: inb.evidence_url || '',
            scanned_barcodes: allShipmentBarcodes,
            receivingCompleted: inb.status === 'Complete' || inb.status === 'Received',
            receipt: (inb.status === 'Complete' || inb.status === 'Received') ? {
              completedAt: inb.completed_at || inb.scheduled_date || new Date().toISOString(),
              user: inb.inspector || inb.assigned_staff || 'Manager Gudang',
              notes: inb.notes || '',
              evidence: inb.evidence_url ? [{ name: inb.evidence_url }] : [],
              stockChanges: shipmentItemsList.map((it) => ({
                sku: it.sku || it.code,
                name: it.name,
                category: it.category || '',
                received: it.received != null ? Number(it.received) : Number(it.ordered || 0),
                accepted: it.received != null ? Number(it.received) : Number(it.ordered || 0),
                damaged: Number(it.damaged || 0),
                rejected: Number(it.rejected || 0),
                short: Math.max(0, Number(it.ordered || 0) - Number(it.received || it.ordered || 0)),
                before: null,
                after: null,
                allocations: [],
              })),
              summary: {
                ordered: shipmentItemsList.reduce((s, r) => s + Number(r.ordered || r.quantity || 0), 0),
                received: shipmentItemsList.reduce((s, r) => s + Number(r.received != null ? r.received : r.ordered || 0), 0),
                accepted: inb.accepted_units != null && Number(inb.accepted_units) > 0
                  ? Number(inb.accepted_units)
                  : shipmentItemsList.reduce((s, r) => s + Number(r.received != null ? r.received : r.ordered || 0), 0),
                damaged: shipmentItemsList.reduce((s, r) => s + Number(r.damaged || 0), 0),
                rejected: shipmentItemsList.reduce((s, r) => s + Number(r.rejected || 0), 0),
                short: shipmentItemsList.reduce((s, r) => s + Math.max(0, Number(r.ordered || 0) - Number(r.received || r.ordered || 0)), 0),
              },
              dispositions: [],
            } : null,
            products: shipmentItemsList,
          };
        });
        setShipments(withProductTypes(mappedInbounds, []));
      } else {
        setShipments([]);
      }

      // 6. Data Outbound Shipments (sudah diambil paralel di atas)
      if (Array.isArray(outbounds)) {
        const mappedOutbounds = outbounds.map((out) => {
          const products = (out.items || []).map((it) => ({
            id: it.product_id,
            sku: it.product_sku || it.sku,
            name: it.product_name || it.name,
            rack: it.rack || 'A-01',
            quantity: Number(it.quantity || it.requested_qty || it.ordered_qty || 0),
            ordered_qty: Number(it.ordered_qty || it.quantity || 0),
            fulfilled_qty: Number(it.fulfilled_qty || it.shipped_qty || 0),
            damaged_qty: Number(it.damaged_qty || 0),
            barcodes: it.barcodes || [],
            current: Number(it.current_stock || 0),
            unit: it.unit || 'Pcs',
            category: it.category || 'Standard',
            image_url: it.image_url || null,
          }));

          const totalUnits = products.length > 0
            ? products.reduce((sum, p) => sum + p.quantity, 0)
            : Number(out.units) || 0;

          return {
            id: out.outbound_number || `OUT-${String(out.id).padStart(4, '0')}`,
            backendId: out.id,
            type: out.outbound_type || 'Customer order',
            destination: out.destination || 'Main Customer',
            reference: out.reference || `SO-${out.id}`,
            date: out.scheduled_date ? String(out.scheduled_date).slice(0, 10) : new Date().toISOString().slice(0, 10),
            time: out.scheduled_time ? String(out.scheduled_time).slice(0, 5) : '09:00',
            startedAt: out.started_at || null,
            inspectionCompletedAt: out.inspection_completed_at || null,
            completedAt: out.completed_at || null,
            dock: out.dock || '1',
            priority: out.priority || 'Normal',
            staff: out.assigned_staff || 'Staf Dok',
            assigned_staff: out.assigned_staff || 'Staf Dok',
            inspector: out.inspector || '',
            scanned_barcodes: out.scanned_barcodes || '',
            units: totalUnits,
            items: products.length || Number(out.items_count) || 1,
            status: out.status || 'Scheduled',
            carrier: out.carrier || '',
            tracking: out.tracking_number || '',
            notes: out.notes || '',
            products,
            dispatch:
              out.status === 'Shipped'
                ? {
                    carrier: out.carrier || 'Not recorded',
                    units: totalUnits,
                    tracking: out.tracking_number || '-',
                    driver: out.driver || '-',
                    plate: out.plate || '-',
                    stockChanges: products.map((p) => ({
                      sku: p.sku,
                      name: p.name,
                      quantity: p.quantity,
                      box: '-',
                      before: p.current + p.quantity,
                      after: p.current,
                    })),
                    isHistoricalSample: false,
                  }
                : null,
          };
        });
        setOutboundShipments(withProductTypes(mappedOutbounds, []));
      } else {
        setOutboundShipments([]);
      }

      // 7. Data Audit Logs (diambil paralel hanya jika halaman audit/dashboard atau foreground sync)
      if (logsRes && logsRes.ok) {
        const mappedLogs = logsRes.data.map((l, idx) => {
          let parsedBarcodes = [];
          if (l.scanned_barcodes) {
            try {
              parsedBarcodes = typeof l.scanned_barcodes === 'string' ? JSON.parse(l.scanned_barcodes) : l.scanned_barcodes;
            } catch (_) {
              parsedBarcodes = String(l.scanned_barcodes).split(',').map((s) => s.trim()).filter(Boolean);
            }
          }

          const actionUpper = String(l.action || '').toUpperCase();
          let detailsText = `Action ${l.action} on ${l.table_affected || 'database'}`;
          let referenceText = l.record_id ? `#${l.record_id}` : 'System';

          if (l.table_affected === 'inbound_shipments') {
            referenceText = l.inbound_number || `#${l.record_id}`;
            const barcodeInfo = parsedBarcodes.length > 0 ? ` · ${parsedBarcodes.length} barcode fisik discan` : '';
            detailsText = `Dokumen inbound ${referenceText}${barcodeInfo}`;
          } else if (l.table_affected === 'outbound_shipments') {
            referenceText = l.outbound_number || `#${l.record_id}`;
            detailsText = `Pengiriman outbound ${referenceText}${l.outbound_destination ? ` · ${l.outbound_destination}` : ''}`;
          } else if (l.table_affected === 'purchase_orders') {
            referenceText = l.po_number || `#${l.record_id}`;
            detailsText = `Purchase Order ${referenceText}`;
          } else if (l.table_affected === 'suppliers') {
            referenceText = l.supplier_name || `#${l.record_id}`;
            detailsText = `Supplier ${referenceText}`;
          } else if (l.table_affected === 'buyers') {
            referenceText = l.buyer_name || `#${l.record_id}`;
            detailsText = `Buyer ${referenceText}`;
          } else if (l.table_affected === 'products' && l.product_sku) {
            referenceText = l.product_sku;
            detailsText = `Produk ${l.product_name || l.product_sku} (${actionUpper})`;
          }

          const isCritical = /(FAILED|CRITICAL|CLEARED)/.test(actionUpper);
          const isWarning = /(DELETE|DELETED|DEACTIVATED|REJECTED|ISSUE)/.test(actionUpper);

          return {
            id: `EVT-${l.id || idx + 1}`,
            date: l.created_at || new Date().toISOString(),
            timestamp: l.created_at || new Date().toISOString(),
            module: l.table_affected ? l.table_affected.charAt(0).toUpperCase() + l.table_affected.slice(1) : 'System',
            table_affected: l.table_affected || null,
            record_id: l.record_id || null,
            action: l.action || 'Updated',
            reference: referenceText,
            user: l.user_name || (l.user_id ? `User #${l.user_id}` : 'System'),
            warehouse: activeWarehouseMetaRef.current?.warehouseName || 'Main Warehouse',
            status: isCritical ? 'Failure' : isWarning ? 'Warning' : 'Success',
            severity: isCritical ? 'Critical' : isWarning ? 'Warning' : 'Info',
            source: 'Backend DB',
            details: detailsText,
            barcodes: parsedBarcodes,
            changes: parsedBarcodes.length > 0 ? [{ field: 'Scanned Barcodes', before: 'None', after: parsedBarcodes.join(', ') }] : [],
          };
        });
        setAuditEvents(mappedLogs);
        setAuditStatus({ loading: false, error: '' });
      } else if (logsRes) {
        setAuditStatus({ loading: false, error: logsRes.error || 'Gagal memuat audit log dari server.' });
      }

      // 8. Data Lokasi / Racks (sudah diambil paralel di atas)
      if (Array.isArray(locs) && locs.length > 0) {
        setRacks(
          locs.map((l) => ({
            id: l.location_code || `LOC-${l.id}`,
            zone: l.zone || 'General',
            capacity: 200,
            used: 0,
          }))
        );
      }

      // 9. Data Akun Staf (sudah diambil paralel di atas)
      if (Array.isArray(remoteStaff) && remoteStaff.length > 0) {
        setStaffAccounts(
          remoteStaff.map((u) => ({
            id: u.id,
            fullName: u.name,
            contact: u.email,
            phone: u.phone || '',
            role: u.role_title || 'Staf',
            role_description: u.role_description || '',
            team: u.team || '',
            team_description: u.team_description || '',
            username: u.username || (u.email ? u.email.split('@')[0] : `staff_${u.id}`),
            warehouse: u.warehouse || 'Main Warehouse',
            warehouseCode: warehouseDirectory.find((w) => w.warehouseName === (u.warehouse || 'Main Warehouse'))?.warehouseCode || 'WH-01',
            createdAt: u.created_at || new Date().toISOString(),
            createdBy: 'Manager',
            lastLogin: null,
            passwordChangedAt: null,
            requirePasswordChange: false,
            suspended: !u.is_active,
          }))
        );
      } else {
        setStaffAccounts([]);
      }

      // 9.1 Snapshot Warehouse Layout (hanya fetch snapshot penuh bila di halaman layout/dashboard atau foreground sync)
      if (Array.isArray(whList) && whList.length > 0) {
        const mappedDir = whList.map((w) => ({
          id: w.id,
          warehouseName: w.name,
          warehouseCode: w.code,
          organization: w.organization || '',
          city: w.city || '',
        }));
        setWarehouseDirectory(mappedDir);
        setStaffAccounts((prev) =>
          prev.map((st) => ({
            ...st,
            warehouseCode:
              mappedDir.find(
                (w) => String(w.warehouseName || '').trim().toLowerCase() === String(st.warehouse || '').trim().toLowerCase()
              )?.warehouseCode || st.warehouseCode,
          }))
        );

        const sessionUserWh = String(getValidSessionUser()?.warehouse || '').trim().toLowerCase();
        const targetName = sessionUserWh || String(activeWarehouseMetaRef.current?.warehouseName || '').trim().toLowerCase();
        const targetCode = String(activeWarehouseMetaRef.current?.warehouseCode || '').trim().toLowerCase();
        const matchedWh =
          (targetName && whList.find((w) => String(w.name || '').trim().toLowerCase() === targetName)) ||
          (targetCode && whList.find((w) => String(w.code || '').trim().toLowerCase() === targetCode)) ||
          whList.find((w) => String(w.code || '').trim().toUpperCase() === 'WH-MAIN') ||
          whList.find((w) => String(w.name || '').trim().toLowerCase() === 'main warehouse') ||
          whList.find(
            (w) =>
              !/^WH-(API|DIFF|PERF|GEN|PATH|STRUCT|SNAP)/i.test(String(w.code || '')) &&
              !/\b(test|benchmark)\b/i.test(String(w.name || ''))
          ) ||
          whList[0];
        if (matchedWh?.id) {
          setWarehouse({
            id: matchedWh.id,
            warehouseName: matchedWh.name,
            warehouseCode: matchedWh.code,
            organization: matchedWh.organization || '',
            city: matchedWh.city || '',
          });
          setPreferences((prev) =>
            prev.warehouse?.name === 'Main Warehouse' && matchedWh.name
              ? { ...prev, warehouse: { ...prev.warehouse, name: matchedWh.name } }
              : prev
          );
          if (shouldLoadLayout) {
            const snapshot = await warehouseLayoutApi.getLayout(matchedWh.id);
            if (snapshot) setWarehouseLayout(snapshot);
          }
        }
      }

      // 9.2 Pengaturan gudang (sudah diambil paralel di atas)
      if (remoteSettings?.success && remoteSettings.preferences) {
        const ra = remoteSettings.preferences.appearance || {};
        const normLang = ra.language === 'id' ? 'id-ID' : ra.language === 'en' ? 'en-US' : ra.language;
        const normDate = ra.dateFormat === 'DD/MM/YYYY' ? 'numeric' : ra.dateFormat;
        setPreferences((prev) => {
          const next = {
            warehouse: { ...prev.warehouse, ...(remoteSettings.preferences.warehouse || {}) },
            notifications: { ...prev.notifications, ...(remoteSettings.preferences.notifications || {}) },
            security: { ...prev.security, ...(remoteSettings.preferences.security || {}) },
            appearance: {
              ...prev.appearance,
              ...ra,
              ...(normLang && ['id-ID', 'en-US'].includes(normLang) ? { language: normLang } : {}),
              ...(normDate && ['medium', 'numeric'].includes(normDate) ? { dateFormat: normDate } : {}),
            },
          };
          return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
        });
      }

      console.log('[Susuno Web] Database loaded successfully:', {
        products: prodRes.ok ? prodRes.data.length : 0,
        purchaseOrders: Array.isArray(pos) ? pos.length : 0,
        suppliers: Array.isArray(sups) ? sups.length : 0,
        buyers: Array.isArray(buyers) ? buyers.length : 0,
        inbounds: Array.isArray(inbounds) ? inbounds.length : 0,
      });
      lastSyncAtRef.current = Date.now();
    } catch (err) {
      console.error('Error loading remote data from backend:', err);
    } finally {
      isSyncingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticatedSession) return;
    loadRemoteData();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadRemoteData({ background: true });
    }, 45000);
    const onVisible = () => {
      if (typeof document !== 'undefined' && !document.hidden && Date.now() - lastSyncAtRef.current > 20000) {
        loadRemoteData({ background: true });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isAuthenticatedSession, loadRemoteData]);

  // Staff Management operations
  async function createStaff(draft) {
    const roleFinal = draft.role && draft.role.trim() !== '' ? draft.role.trim() : 'Staf';
    draft = {
      ...draft,
      role: roleFinal,
      warehouse:
        assignedWarehouses.find((name) => name.toLowerCase() === draft.warehouse.trim().toLowerCase()) ||
        draft.warehouse.trim(),
    };
    const errors = validateStaff(draft, staffAccounts, assignedWarehouses);
    if (Object.keys(errors).length) return { error: Object.values(errors)[0] };

    const email = draft.contact.includes('@')
      ? draft.contact.trim()
      : `${draft.username.trim().toLowerCase()}@staff.susuno.local`;

    try {
      const res = await usersApi.createStaff({
        name: draft.fullName.trim(),
        username: draft.username.trim(),
        email,
        password: draft.password,
        role_title: draft.role,
        team: draft.team || null,
        team_description: draft.team_description || '',
        warehouse: draft.warehouse,
      });

      if (!res.success) {
        return { error: res.message || 'Gagal menyimpan akun staf ke database.' };
      }

      const newId = res.userId || 'STF-' + Date.now();
      const record = {
        id: newId,
        fullName: draft.fullName.trim(),
        contact: email,
        role: draft.role,
        username: draft.username.trim(),
        warehouse: draft.warehouse,
        warehouseCode: warehouseDirectory.find((row) => row.warehouseName === draft.warehouse)?.warehouseCode || 'WH-01',
        createdAt: new Date().toISOString(),
        createdBy: effectiveManager?.fullName || 'Manager',
        lastLogin: null,
        passwordChangedAt: null,
        requirePasswordChange: true,
        suspended: false,
      };
      setStaffAccounts((current) => [record, ...current]);
      logEvent({
        module: 'Staff Management',
        action: 'Staff account created',
        reference: `#${newId}`,
        details: record.fullName + ' · ' + record.role,
        changes: [
          { field: 'Account status', before: 'Not created', after: 'Active' },
          { field: 'Email', before: 'Not assigned', after: record.contact },
        ],
      });
      return { staff: record };
    } catch (err) {
      console.error('Failed to create staff account:', err);
      return { error: err.message || 'Terjadi kesalahan saat menghubungi server.' };
    }
  }

  async function editStaff(id, values) {
    const roleFinal = values.role && values.role.trim() !== '' ? values.role.trim() : 'Staf';
    values = {
      ...values,
      role: roleFinal,
      warehouse:
        assignedWarehouses.find((name) => name.toLowerCase() === values.warehouse.trim().toLowerCase()) ||
        values.warehouse.trim(),
    };
    const row = staffAccounts.find((item) => item.id === id);
    if (!row) return { error: 'Staff account not found.' };
    if (!values.role || !assignedWarehouses.includes(values.warehouse))
      return { error: 'Choose a valid role and warehouse.' };
    const changes = ['role', 'warehouse', 'team', 'role_description', 'team_description']
      .filter((key) => (row[key] || '') !== (values[key] || ''))
      .map((key) => ({ field: key, before: row[key], after: values[key] }));

    try {
      if (!isNaN(Number(id))) {
        const res = await usersApi.update(id, {
          username: values.username,
          role_title: values.role,
          role_description: values.role_description,
          team: values.team,
          team_description: values.team_description,
          warehouse: values.warehouse,
        });
        if (!res.success) {
          return { error: res.message || 'Gagal memperbarui staf di database.' };
        }
      }
      setStaffAccounts((current) =>
        current.map((item) =>
          item.id === id
            ? {
                ...item,
                ...values,
                warehouseCode: warehouseDirectory.find((row2) => row2.warehouseName === values.warehouse)?.warehouseCode || 'WH-01',
              }
            : item
        )
      );
      logEvent({ module: 'Staff Management', action: 'Staff assignment updated', reference: `#${id}`, details: row.fullName, changes });
      return {};
    } catch (err) {
      console.error('Failed to update staff:', err);
      return { error: err.message || 'Gagal memperbarui staf di database.' };
    }
  }

  async function resetStaff(id, newPassword) {
    const row = staffAccounts.find((item) => item.id === id);
    if (!row || row.suspended) return { error: 'Reactivate this staff account before resetting its credential.' };

    try {
      if (newPassword && row.contact) {
        const res = await usersApi.resetPassword(row.contact, newPassword);
        if (!res.success) {
          return { error: res.message || 'Gagal mereset password di database.' };
        }
      }
      setStaffAccounts((current) =>
        current.map((item) =>
          item.id === id
            ? { ...item, requirePasswordChange: true, temporaryIssuedAt: new Date().toISOString() }
            : item
        )
      );
      logEvent({
        module: 'Staff Management',
        action: 'Temporary password reset',
        reference: `#${id}`,
        details: row.fullName + ' · Password reset in database',
        changes: [{ field: 'Password change required', before: row.requirePasswordChange, after: true }],
      });
      return {};
    } catch (err) {
      console.error('Failed to reset staff password:', err);
      return { error: err.message || 'Gagal mereset password di database.' };
    }
  }

  async function suspendStaff(id, suspended) {
    const row = staffAccounts.find((item) => item.id === id);
    if (!row) return { error: 'Staff account not found.' };
    if (row.suspended === suspended) return { unchanged: true };

    try {
      if (!isNaN(Number(id))) {
        const res = suspended ? await usersApi.suspend(id) : await usersApi.activate(id);
        if (!res.success) {
          return { error: res.message || 'Gagal mengubah status staf di database.' };
        }
      }
      setStaffAccounts((current) => current.map((item) => (item.id === id ? { ...item, suspended } : item)));
      logEvent({
        module: 'Staff Management',
        action: suspended ? 'Staff access suspended' : 'Staff access reactivated',
        reference: `#${id}`,
        details: row.fullName,
        changes: [{ field: 'Suspended', before: row.suspended, after: suspended }],
      });
      return {};
    } catch (err) {
      console.error('Failed to toggle staff active status:', err);
      return { error: err.message || 'Gagal mengubah status staf di database.' };
    }
  }

  async function saveManagerProfile(values) {
    const errors = validateProfile(values);
    if (Object.keys(errors).length) return { error: Object.values(errors)[0] };
    const next = {
      fullName: values.fullName.trim(),
      username: (values.username || '').trim(),
      email: values.email.trim(),
      phone: values.phone.trim(),
      jobTitle: values.jobTitle.trim(),
      photo: values.photo || null,
    };
    const changes = ['fullName', 'username', 'email', 'phone', 'jobTitle']
      .filter((key) => (effectiveManager[key] || '') !== next[key])
      .map((key) => ({ field: key, before: effectiveManager[key], after: next[key] }));
    if ((effectiveManager.photo || null) !== next.photo) {
      changes.push({
        field: 'Profile photo',
        before: effectiveManager.photo ? 'Set' : 'Not set',
        after: next.photo ? 'Updated' : 'Removed',
      });
    }
    if (!changes.length) return { unchanged: true };

    const res = await usersApi.updateProfile({
      name: next.fullName,
      username: next.username,
      email: next.email,
      phone: next.phone,
      role_title: next.jobTitle,
      photo: next.photo,
    });
    if (!res.success) {
      return { error: res.message || 'Gagal menyimpan profil ke database.' };
    }

    const savedUser = res.user || {};
    const mergedUser = {
      ...(getUser() || {}),
      ...savedUser,
      name: savedUser.name || next.fullName,
      fullName: savedUser.name || next.fullName,
      username: savedUser.username || next.username,
      email: savedUser.email || next.email,
      phone: savedUser.phone ?? next.phone,
      role_title: savedUser.role_title || next.jobTitle,
      jobTitle: savedUser.role_title || next.jobTitle,
      photo: savedUser.photo ?? next.photo,
    };
    setAuthSession(getToken(), mergedUser);
    setManager((current) => ({
      ...current,
      ...mergedUser,
    }));
    setLoginEmail(next.email);
    logEvent({
      module: 'Settings',
      action: 'Manager profile updated',
      reference: 'MGR-001',
      details: 'Manager profile updated and saved to database',
      changes,
    });
    return {};
  }

  async function saveWarehouseDetails({ organization, city }) {
    const cleanOrg = String(organization || '').trim();
    const cleanCity = String(city || '').trim();
    const targetId = effectiveWarehouse?.id;
    if (targetId) {
      const res = await warehouseLayoutApi.updateWarehouse(targetId, {
        organization: cleanOrg,
        city: cleanCity,
      });
      if (!res.success) {
        return { error: res.message || 'Gagal menyimpan detail gudang ke database.' };
      }
    }
    setWarehouse((current) => ({
      ...(current || {}),
      organization: cleanOrg,
      city: cleanCity,
    }));
    setWarehouseDirectory((current) =>
      current.map((row) =>
        row.id === targetId || row.warehouseName === effectiveWarehouse.warehouseName
          ? { ...row, organization: cleanOrg, city: cleanCity }
          : row
      )
    );
    return {};
  }

  function savePreferences(group, values) {
    if (group === 'warehouse') {
      values = {
        ...values,
        name:
          assignedWarehouses.find((name) => name.toLowerCase() === values.name.trim().toLowerCase()) ||
          values.name.trim(),
      };
    }
    if (!['warehouse', 'notifications', 'security', 'appearance'].includes(group)) {
      return { error: 'Unknown preferences section.' };
    }
    const current = preferences[group];
    if (Object.keys(current).some((key) => !(key in values))) return { error: 'Preferences are incomplete.' };
    if (
      group === 'warehouse' &&
      (!assignedWarehouses.includes(values.name) ||
        !['asc', 'desc'].includes(values.rackSort) ||
        !['reorder', 'critical'].includes(values.lowThreshold) ||
        ![7, 14, 30].includes(values.predictionDays))
    ) {
      return { error: 'Choose valid warehouse preferences.' };
    }
    if (group === 'security' && ![15, 30, 60].includes(values.idleMinutes)) {
      return { error: 'Choose a supported idle timeout.' };
    }
    if (
      group === 'appearance' &&
      (!['light', 'dark'].includes(values.theme) ||
        !['en-US', 'id-ID'].includes(values.language) ||
        !['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'].includes(values.timeZone) ||
        !['medium', 'numeric'].includes(values.dateFormat) ||
        !['id-ID', 'en-US'].includes(values.numberLocale))
    ) {
      return { error: 'Choose valid appearance and regional preferences.' };
    }
    const changes = Object.keys(current)
      .filter((key) => current[key] !== values[key])
      .map((key) => ({ field: key, before: current[key], after: values[key] }));
    if (!changes.length) return { unchanged: true };
    const nextPreferences = { ...preferences, [group]: { ...values } };
    setPreferences(nextPreferences);
    if (group === 'appearance' && values.language) {
      const nextLang = String(values.language).toLowerCase().startsWith('en') ? 'en' : 'id';
      try { localStorage.setItem('susuno_lang', nextLang); } catch {}
      window.dispatchEvent(new CustomEvent('susuno:sync-lang', { detail: { lang: nextLang } }));
    }
    settingsApi.update(nextPreferences).catch(() => {});
    logEvent({
      module: 'Settings',
      action: group === 'security' && changes.some((row) => row.field === 'twoStep') ? 'Two-step verification updated' : 'Preferences updated',
      reference: group,
      details: group + ' preferences saved',
      changes,
    });
    return {};
  }

  async function changeManagerPassword(current, next) {
    if (!strongPassword(next) || next === current) {
      return { error: 'Choose a different password with at least 10 characters, a letter, number, and symbol.' };
    }
    const res = await authApi.changePassword({ currentPassword: current, newPassword: next });
    if (!res.success) {
      return { error: res.message || 'Gagal memperbarui password di server.' };
    }
    setPasswordChangedAt(new Date().toISOString());
    logEvent({
      module: 'Settings',
      action: 'Password changed',
      reference: String(effectiveManager.id || 'MGR'),
      details: 'Manager password updated in database; password values are not recorded',
      changes: [],
    });
    return {};
  }

  function revokeOtherSessions() {
    if (!otherSessions.length) return;
    setOtherSessions([]);
    logEvent({
      module: 'Settings',
      action: 'Demo sessions removed',
      reference: 'Session',
      details: 'Sample mobile session removed. No external device contacted',
      changes: [],
    });
  }

  function finishSignIn() {
    setSessionStartedAt(new Date().toISOString());
    setStep('dashboard');
    loadRemoteData();
  }

  // Purchase Order Operations
  async function decidePO(id, status) {
    const order = poOrders.find((row) => row.id === id);

    // Self-approval check: izinkan manajer menyetujui PO buatannya sendiri pada mode otoritas tunggal / simulasi
    const isSelfApproval = status === 'Approved' && order?.requestedBy && order.requestedBy === effectiveManager.fullName;
    if (isSelfApproval) {
      logEvent({
        module: 'Purchase Orders',
        action: 'Self-approval authorized',
        reference: id,
        details: `Disetujui oleh manajer pembuat (${order.requestedBy}) dalam mode otoritas tunggal / simulasi`,
      });
    }

    const result = decidePurchaseOrder(
      order,
      status,
      effectiveManager.fullName,
      new Date().toISOString()
    );
    if (!result.error) {
      setPoOrders((current) => current.map((row) => (row.id === id ? result.order : row)));
      logEvent({
        module: 'Purchase Orders',
        action: `Order ${status.toLowerCase()}`,
        reference: id,
        details: `Decision recorded: ${status}`,
        changes: [{ field: 'PO status', before: 'Pending', after: status }],
      });

      // Update PO status di backend MySQL (backend juga akan otomatis membuat Inbound Shipment dan items-nya)
      const matchedPO = poOrders.find((row) => row.id === id);
      let syncedFromBackend = false;
      if (matchedPO?.backendId) {
        try {
          await purchaseOrdersApi.updateStatus(matchedPO.backendId, status.toLowerCase());
          await loadRemoteData();
          syncedFromBackend = true;
        } catch (err) {
          console.error('Failed to update PO status on backend:', err);
        }
      }

      // Pastikan Inbound Shipment masuk ke state UI hanya jika belum ada dari backend
      if (status === 'Approved') {
        const orderToSchedule = result.order || order;
        if (!syncedFromBackend) {
          setShipments((current) => {
            const alreadyScheduled = current.some((s) => s.po === id && s.status !== 'Received');
            if (alreadyScheduled) return current;

            const nextNum = Math.max(1000, ...current.map((row) => Number(String(row.id).replace('INB-', '')) || 0)) + 1;
            const generatedInbId = `INB-${nextNum}`;
            const autoShipment = {
              id: generatedInbId,
              po: id,
              supplier: orderToSchedule.supplier,
              status: 'Scheduled',
              date: orderToSchedule.expected || new Date().toISOString().slice(0, 10),
              time: '09:00',
              dock: 'D-01',
              staff: effectiveManager.fullName,
              carrier: orderToSchedule.delivery?.carrier || 'Supplier Logistics',
              reference: orderToSchedule.reference || '',
              items: orderToSchedule.products?.length || 1,
              units: orderToSchedule.products?.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0) || 0,
              products: (orderToSchedule.products || []).map((p) => ({ ...p })),
              warehouse: orderToSchedule.deliverTo?.split(' · ')[0] || effectiveWarehouse.warehouseName || 'Main Warehouse',
              source: 'Auto-Scheduled from PO',
              scheduledAt: new Date().toISOString(),
              scheduledBy: effectiveManager.fullName,
            };

            return [autoShipment, ...current];
          });
        }

        logEvent({
          module: 'Inbound',
          action: 'Inbound auto-scheduled',
          reference: id,
          details: `Auto-scheduled from approved PO ${id}`,
          changes: [{ field: 'Status', before: 'Unscheduled', after: 'Scheduled' }],
        });
      }
    }
    return result;
  }

  async function createPO(values) {
    const result = createPurchaseOrder({
      values,
      orders: poOrders,
      inventory: inventoryItems,
      user: effectiveManager.fullName,
      date: new Date().toISOString(),
    });
    if (result.error) {
      return result;
    }

    try {
      let supplierId = values.supplier_id || null;
      let matchedSupplier = suppliersList.find(
        (s) =>
          (values.supplier_id && s.id === values.supplier_id) ||
          (s.name && s.name.toLowerCase().trim() === values.supplier.toLowerCase().trim())
      );

      if (!matchedSupplier || !matchedSupplier.id || typeof matchedSupplier.id !== 'number') {
        const freshSups = await suppliersApi.getAll();
        if (Array.isArray(freshSups) && freshSups.length > 0) {
          setSuppliersList(freshSups);
          matchedSupplier = freshSups.find(
            (s) =>
              (values.supplier_id && s.id === values.supplier_id) ||
              (s.name && s.name.toLowerCase().trim() === values.supplier.toLowerCase().trim())
          );
        }
      }

      if (matchedSupplier?.id) {
        supplierId = matchedSupplier.id;
      } else {
        try {
          const createSupRes = await suppliersApi.create({ name: values.supplier.trim() });
          if (createSupRes.success && (createSupRes.data?.supplierId || createSupRes.data?.id)) {
            supplierId = createSupRes.data?.supplierId || createSupRes.data?.id;
            matchedSupplier = { id: supplierId, name: values.supplier.trim() };
            setSuppliersList((curr) => [...curr, matchedSupplier]);
          }
        } catch (_) {}
      }

      if (!supplierId) {
        return { error: `Supplier "${values.supplier}" tidak ditemukan di database. Pastikan supplier terdaftar terlebih dahulu.` };
      }

      let currentInventory = inventoryItems;
      if (!currentInventory || currentInventory.length === 0) {
        const prods = await productsApi.getAll();
        if (Array.isArray(prods) && prods.length > 0) {
          currentInventory = prods;
        }
      }

      const poItems = [];
      for (const p of values.products) {
        let matchedItem = currentInventory.find(
          (it) =>
            (it.sku && it.sku.toLowerCase() === p.code?.toLowerCase()) ||
            (it.code && it.code.toLowerCase() === p.code?.toLowerCase()) ||
            it.id === p.product_id ||
            it.id === p.id ||
            (it.name && it.name.toLowerCase() === p.name?.toLowerCase())
        );

        let productId = matchedItem?.id;
        if (!productId || typeof productId !== 'number') {
          try {
            const bySku = await productsApi.getBySku(p.code);
            if (bySku?.id) {
              productId = bySku.id;
            }
          } catch (_) {}
        }

        if (!productId) {
          return { error: `Produk "${p.name || p.code}" (SKU: ${p.code}) tidak ditemukan di database gudang.` };
        }

        poItems.push({
          product_id: productId,
          quantity: Number(p.quantity) || 1,
          price: Number(p.unitPrice) || 0,
        });
      }

      if (poItems.length === 0) {
        return { error: 'Tambahkan minimal 1 produk pesanan yang valid.' };
      }

      const res = await purchaseOrdersApi.create({
        po_number: result.order.id,
        supplier_id: supplierId,
        expected_date: values.expected,
        expected_time: values.expectedTime || '09:00',
        payment_terms: values.terms || 'Net 30',
        reference: values.reference || '',
        notes: values.notes || '',
        deliver_to: values.deliverTo || 'Main Warehouse',
        total_amount: result.order.total,
        status: 'pending',
        items: poItems,
      });

      if (!res.success) {
        return { error: res.data?.message || 'Gagal menyimpan Purchase Order ke database server.' };
      }

      const backendId = res.data?.poId || res.data?.id;
      const orderWithSup = {
        ...result.order,
        backendId,
        supplier: values.supplier.trim(),
        supplier_id: supplierId,
      };

      setPoOrders((current) => [orderWithSup, ...current]);
      logEvent({
        module: 'Purchase Orders',
        action: 'Order created',
        reference: result.order.id,
        details: `${values.supplier.trim()} · Pending approval`,
        changes: [{ field: 'PO status', before: 'Not created', after: 'Pending' }],
      });

      return { order: orderWithSup };
    } catch (err) {
      console.error('Failed to create PO on backend:', err);
      return { error: err.message || 'Terjadi kesalahan saat memproses Purchase Order.' };
    }
  }

  // Suppliers Management
  async function createSupplier(data) {
    try {
      const res = await suppliersApi.create(data);
      if (!res.success) {
        if (res.status === 401 || res.data?.message?.toLowerCase().includes('token')) {
          return { error: 'Sesi login telah berakhir atau token tidak ditemukan. Silakan logout lalu login kembali dengan akun Manager.' };
        }
        const errorMsg = res.data?.error
          ? `${res.data.message || 'Error'}: ${res.data.error}`
          : (res.data?.message || res.error || 'Gagal menyimpan supplier ke database MySQL');
        return { error: errorMsg };
      }
      const newId = res.data?.supplierId;
      const newSupplier = { id: newId, ...data, created_at: new Date().toISOString() };
      setSuppliersList((current) => [newSupplier, ...current]);

      try {
        const refreshed = await suppliersApi.getAll();
        if (Array.isArray(refreshed) && refreshed.length > 0) {
          setSuppliersList(refreshed);
        }
      } catch (syncErr) {
        console.warn('Sync suppliers warning:', syncErr);
      }

      logEvent({
        module: 'Suppliers',
        action: 'Supplier created',
        reference: `SUP-${String(newId).padStart(3, '0')}`,
        details: `${data.name} · PIC: ${data.contact_person || '-'}`,
      });
      return { success: true, supplier: newSupplier };
    } catch (err) {
      return { error: err.message || 'Gagal menyimpan supplier' };
    }
  }

  async function updateSupplier(id, data) {
    try {
      const res = await suppliersApi.update(id, data);
      if (!res.success) {
        if (res.status === 401 || res.data?.message?.toLowerCase().includes('token')) {
          return { error: 'Sesi login telah berakhir atau token tidak ditemukan. Silakan logout lalu login kembali dengan akun Manager.' };
        }
        const errorMsg = res.data?.error
          ? `${res.data.message || 'Error'}: ${res.data.error}`
          : (res.data?.message || res.error || 'Gagal memperbarui data supplier di database');
        return { error: errorMsg };
      }
      setSuppliersList((current) => current.map((s) => (s.id === id ? { ...s, ...data } : s)));

      try {
        const refreshed = await suppliersApi.getAll();
        if (Array.isArray(refreshed) && refreshed.length > 0) {
          setSuppliersList(refreshed);
        }
      } catch (syncErr) {
        console.warn('Sync suppliers warning:', syncErr);
      }

      logEvent({
        module: 'Suppliers',
        action: 'Supplier updated',
        reference: `SUP-${String(id).padStart(3, '0')}`,
        details: `Updated info for ${data.name}`,
      });
      return { success: true };
    } catch (err) {
      return { error: err.message || 'Gagal memperbarui supplier' };
    }
  }

  async function deleteSupplier(id) {
    try {
      const matched = suppliersList.find((s) => s.id === id);
      const res = await suppliersApi.remove(id);
      if (!res.success) {
        if (res.status === 401 || res.data?.message?.toLowerCase().includes('token')) {
          return { error: 'Sesi login telah berakhir atau token tidak ditemukan. Silakan logout lalu login kembali dengan akun Manager.' };
        }
        const errorMsg = res.data?.error
          ? `${res.data.message || 'Error'}: ${res.data.error}`
          : (res.data?.message || res.error || 'Gagal menghapus supplier dari database');
        return { error: errorMsg };
      }
      setSuppliersList((current) => current.filter((s) => s.id !== id));

      try {
        const refreshed = await suppliersApi.getAll();
        if (Array.isArray(refreshed)) {
          setSuppliersList(refreshed);
        }
      } catch (syncErr) {
        console.warn('Sync suppliers warning:', syncErr);
      }

      logEvent({
        module: 'Suppliers',
        action: 'Supplier deleted',
        reference: `SUP-${String(id).padStart(3, '0')}`,
        details: `Deleted supplier ${matched?.name || id}`,
        severity: 'Warning',
      });
      return { success: true };
    } catch (err) {
      return { error: err.message || 'Gagal menghapus supplier' };
    }
  }

  async function deleteProduct(id) {
    try {
      const matched = inventoryItems.find((item) => String(item.id) === String(id));
      const res = await productsApi.remove(id);
      if (!res.success) {
        if (res.status === 401 || res.data?.message?.toLowerCase().includes('token')) {
          return { error: 'Sesi login telah berakhir atau token tidak ditemukan. Silakan logout lalu login kembali dengan akun Manager.' };
        }
        const errorMsg = res.data?.error
          ? `${res.data.message || 'Error'}: ${res.data.error}`
          : (res.data?.message || res.error || 'Gagal menghapus produk dari database');
        return { error: errorMsg };
      }
      setInventoryItems((current) => current.filter((item) => String(item.id) !== String(id)));
      if (matched) {
        logEvent({
          module: 'Inventory',
          action: 'Product deleted',
          reference: matched.sku,
          status: 'Deleted',
          details: `Produk "${matched.name}" (${matched.sku}) dihapus dari katalog.`,
        });
      }
      await loadRemoteData();
      return { success: true };
    } catch (err) {
      return { error: err.message || 'Gagal menghapus produk' };
    }
  }

  // Buyers Management
  async function createBuyer(data) {
    try {
      const res = await buyersApi.create(data);
      if (!res.success) {
        if (res.status === 401 || res.data?.message?.toLowerCase().includes('token')) {
          return { error: 'Sesi login telah berakhir atau token tidak ditemukan. Silakan logout lalu login kembali dengan akun Manager.' };
        }
        return { error: res.data?.message || res.error || 'Gagal menyimpan buyer ke database MySQL' };
      }
      const newId = res.data?.buyerId;
      const newBuyer = { id: newId, ...data, created_at: new Date().toISOString() };
      setBuyersList((current) => [newBuyer, ...current]);

      try {
        const refreshed = await buyersApi.getAll();
        if (Array.isArray(refreshed)) {
          setBuyersList(refreshed);
        }
      } catch (syncErr) {
        console.warn('Sync buyers warning:', syncErr);
      }

      logEvent({
        module: 'Buyers',
        action: 'Buyer created',
        reference: `BUY-${String(newId).padStart(3, '0')}`,
        details: `${data.name} (${data.buyer_type || 'Retail'})`,
      });
      return { success: true, buyer: newBuyer };
    } catch (err) {
      return { error: err.message || 'Gagal menyimpan buyer' };
    }
  }

  async function updateBuyer(id, data) {
    try {
      const res = await buyersApi.update(id, data);
      if (!res.success) {
        if (res.status === 401 || res.data?.message?.toLowerCase().includes('token')) {
          return { error: 'Sesi login telah berakhir atau token tidak ditemukan. Silakan logout lalu login kembali dengan akun Manager.' };
        }
        return { error: res.data?.message || res.error || 'Gagal memperbarui data buyer di database' };
      }
      setBuyersList((current) => current.map((b) => (b.id === id ? { ...b, ...data } : b)));

      try {
        const refreshed = await buyersApi.getAll();
        if (Array.isArray(refreshed)) {
          setBuyersList(refreshed);
        }
      } catch (syncErr) {
        console.warn('Sync buyers warning:', syncErr);
      }

      logEvent({
        module: 'Buyers',
        action: 'Buyer updated',
        reference: `BUY-${String(id).padStart(3, '0')}`,
        details: `Updated info for ${data.name}`,
      });
      return { success: true };
    } catch (err) {
      return { error: err.message || 'Gagal memperbarui buyer' };
    }
  }

  async function deleteBuyer(id) {
    try {
      const matched = buyersList.find((b) => b.id === id);
      const res = await buyersApi.remove(id);
      if (!res.success) {
        if (res.status === 401 || res.data?.message?.toLowerCase().includes('token')) {
          return { error: 'Sesi login telah berakhir atau token tidak ditemukan. Silakan logout lalu login kembali dengan akun Manager.' };
        }
        return { error: res.data?.message || res.error || 'Gagal menghapus buyer dari database' };
      }
      setBuyersList((current) => current.filter((b) => b.id !== id));

      try {
        const refreshed = await buyersApi.getAll();
        if (Array.isArray(refreshed)) {
          setBuyersList(refreshed);
        }
      } catch (syncErr) {
        console.warn('Sync buyers warning:', syncErr);
      }

      logEvent({
        module: 'Buyers',
        action: 'Buyer deleted',
        reference: `BUY-${String(id).padStart(3, '0')}`,
        details: `Deleted buyer ${matched?.name || id}`,
        severity: 'Warning',
      });
      return { success: true };
    } catch (err) {
      return { error: err.message || 'Gagal menghapus buyer' };
    }
  }

  async function registerCatalogProduct(productData) {
    try {
      let finalImageUrl = productData.image_url || null;
      if (finalImageUrl && finalImageUrl.startsWith('data:image')) {
        try {
          const upRes = await uploadApi.uploadImage(finalImageUrl, 'products', productData.sku);
          if (upRes.success && upRes.url) {
            finalImageUrl = upRes.url;
          }
        } catch (upErr) {
          console.warn('Upload image warning, using data URI fallback:', upErr);
        }
      }

      const reorderVal = Number(productData.reorder ?? productData.reorder_level) || 15;
      const res = await productsApi.create({
        name: productData.name.trim(),
        sku: productData.sku.trim(),
        category_id: productData.category_id ? Number(productData.category_id) : null,
        supplier_id: productData.supplier_id ? Number(productData.supplier_id) : null,
        stock_quantity: Number(productData.stock_quantity) || 0,
        reorder_level: reorderVal,
        unit: productData.unit || 'pcs',
        weight: productData.weight !== undefined && productData.weight !== '' && !isNaN(Number(productData.weight)) ? Number(productData.weight) : null,
        weight_unit: productData.weight_unit || 'kg',
        price: Number(productData.price) || 0,
        cost_price: Number(productData.cost_price ?? productData.price) || 0,
        location_id: productData.location_id ? Number(productData.location_id) : null,
        image_url: finalImageUrl,
        description: productData.notes || productData.description || '',
      });

      if (!res.success) {
        const errorMsg = res.data?.message || res.error || 'Gagal mendaftarkan produk katalog ke database';
        return { error: errorMsg };
      }

      const newId = res.data?.productId;
      const matchedSupplier = suppliersList.find((s) => s.id === Number(productData.supplier_id));
      const supplierName = matchedSupplier?.name || productData.supplier_name || 'Warehouse Partner';

      const newProductItem = {
        id: newId,
        sku: productData.sku.trim(),
        name: productData.name.trim(),
        category: productData.category_name || 'General',
        category_id: productData.category_id ? Number(productData.category_id) : null,
        current: Number(productData.stock_quantity) || 0,
        reorder: Number(productData.reorder) || 15,
        unit: productData.unit || 'pcs',
        weight: productData.weight !== undefined && productData.weight !== '' && !isNaN(Number(productData.weight)) ? Number(productData.weight) : null,
        weight_unit: productData.weight_unit || 'kg',
        price: Number(productData.price) || 0,
        cost_price: Number(productData.cost_price ?? productData.price) || 0,
        unitCost: Number(productData.cost_price ?? productData.price) || 0,
        costCurrency: 'IDR',
        rack: productData.location_id ? 'A-01' : 'Unassigned',
        zone: productData.location_id ? 'Zone A' : 'Pending Placement',
        location_id: productData.location_id ? Number(productData.location_id) : null,
        image_url: finalImageUrl,
        description: productData.notes || '',
        notes: productData.notes || '',
        status: stockStatus({ current: Number(productData.stock_quantity) || 0, reorder: Number(productData.reorder) || 15 }),
        warehouse: effectiveWarehouse.warehouseName || 'Main Warehouse',
        supplier: supplierName,
        supplier_id: Number(productData.supplier_id),
        is_in_inventory: Number(productData.stock_quantity) > 0 || Boolean(productData.location_id),
        pending_inbound: !(Number(productData.stock_quantity) > 0 || Boolean(productData.location_id)),
      };

      setInventoryItems((curr) => [newProductItem, ...curr]);

      try {
        const refreshedRes = await productsApi.fetchList();
        if (refreshedRes.ok && refreshedRes.data.length > 0) {
          setInventoryItems(refreshedRes.data.map(mapRemoteProduct));
        }
      } catch (syncErr) {
        console.warn('Sync products warning:', syncErr);
      }

      logEvent({
        module: 'Suppliers',
        action: 'Catalog product registered',
        reference: newProductItem.sku,
        details: `${newProductItem.name} for ${supplierName}`,
      });

      return { success: true, product: newProductItem };
    } catch (err) {
      return { error: err.message || 'Gagal mendaftarkan produk' };
    }
  }

  // Outbound Operations
  async function createOutbound(draft) {
    // Validasi stok sebelum membuat outbound
    if (Array.isArray(draft.products) && draft.products.length > 0) {
      const stockWarnings = draft.products
        .map((p) => {
          const invItem = inventoryItems.find((it) => it.sku === (p.code || p.sku));
          if (!invItem) return null;
          const available = Number(invItem.current) || 0;
          const requested = Number(p.quantity) || 0;
          if (available < requested) {
            return `${invItem.name} (${p.code || p.sku}): stok tersedia ${available}, diminta ${requested}`;
          }
          return null;
        })
        .filter(Boolean);

      if (stockWarnings.length > 0) {
        return {
          error: `Stok tidak mencukupi untuk ${stockWarnings.length} produk:\n• ${stockWarnings.join('\n• ')}\n\nPerbarui stok terlebih dahulu melalui Inbound sebelum membuat outbound.`,
          stockWarning: true,
        };
      }
    }

    const result = createOutboundRecord({
      draft,
      shipments: outboundShipments,
      inventory: inventoryItems,
      user: effectiveManager.fullName,
      date: new Date().toISOString(),
    });
    if (result.error) return result;
    setOutboundShipments((current) => [result.shipment, ...current]);
    logEvent({
      module: 'Outbound',
      action: 'Outbound created',
      reference: result.shipment.id,
      details: `${result.shipment.units} units scheduled`,
      changes: [{ field: 'Status', before: 'Not created', after: 'Scheduled' }],
    });

    try {
      const itemsToSchedule = draft.products.map((p) => {
        const item = inventoryItems.find((it) => it.sku === (p.sku || p.code));
        return {
          product_id: item?.id || p.id || 1,
          quantity: Number(p.quantity) || 0,
          unit_price: Number(item?.price ?? p.price ?? 0),
          sku: p.sku || p.code,
          assigned_staff: p.assigned_staff || draft.staff || 'Semua Staf Lapangan',
        };
      });

      const res = await outboundApi.create({
        outbound_number: result.shipment.id,
        outbound_type: draft.type,
        destination: draft.destination,
        reference: draft.reference,
        scheduled_date: draft.date,
        scheduled_time: draft.time,
        dock: draft.dock || '1',
        priority: draft.priority,
        assigned_staff: draft.staff || 'Semua Staf Lapangan',
        split_tasks: draft.splitTasks ? 1 : 0,
        units: result.shipment.units,
        items_count: result.shipment.items,
        notes: draft.notes,
        carrier: draft.carrier,
        items: itemsToSchedule,
      });

      if (res.success && res.data?.shipmentId) {
        setOutboundShipments((current) =>
          current.map((row) => (row.id === result.shipment.id ? { ...row, backendId: res.data.shipmentId } : row))
        );
      }
    } catch (err) {
      console.error('Failed to sync outbound creation to backend:', err);
    }

    return result;
  }

  function startOutboundPicking(id) {
    const shipment = outboundShipments.find((row) => row.id === id);
    if (!shipment || shipment.status !== 'Scheduled') return { error: 'Only Scheduled shipments can start picking.' };
    const error = validateOutboundItems(shipment.products, inventoryItems);
    if (error) return { error };
    const updated = { ...shipment, status: 'Picking', pickingStartedAt: new Date().toISOString() };
    setOutboundShipments((current) => current.map((row) => (row.id === id ? updated : row)));
    setOutboundDrafts((current) => ({ ...current, [id]: current[id] || newFulfillmentDraft(updated) }));
    logEvent({
      module: 'Outbound',
      action: 'Picking started',
      reference: id,
      details: 'Scheduled order started picking',
      changes: [{ field: 'Status', before: shipment.status, after: updated.status }],
    });

    outboundApi.updateStatus(shipment.backendId || id, 'Picking').catch(() => {});

    return { shipment: updated };
  }

  async function updateOutboundStaff(id, assignedStaff) {
    const shipment = outboundShipments.find((row) => row.id === id);
    if (!shipment) return { error: 'Outbound shipment not found.' };

    const staffName = assignedStaff ? assignedStaff.trim() : 'Semua Staf Lapangan';
    const updated = {
      ...shipment,
      staff: staffName,
      assigned_staff: staffName,
    };

    try {
      const res = await outboundApi.update(shipment.backendId || id, { assigned_staff: staffName });
      if (!res?.success) {
        return { error: res?.data?.message || 'Server menolak perubahan penugasan.' };
      }
    } catch (err) {
      console.error('Failed to update outbound staff assignment:', err);
      return { error: err.message || 'Gagal terhubung ke server.' };
    }

    setOutboundShipments((current) => current.map((row) => (row.id === id ? updated : row)));
    logEvent({
      module: 'Outbound',
      action: 'Staff assignment updated',
      reference: id,
      status: 'Updated',
      details: `Assigned to ${staffName}`,
      changes: [{ field: 'Assigned Staff', before: shipment.staff, after: staffName }],
    });

    return { shipment: updated };
  }

  function saveOutboundDraft(id, draft) {
    const shipment = outboundShipments.find((row) => row.id === id);
    if (!shipment || shipment.dispatch || shipment.pickIssue) return;
    setOutboundDrafts((current) => ({ ...current, [id]: draft }));
  }

  function advanceOutbound(id, draft) {
    const shipment = outboundShipments.find((row) => row.id === id);
    if (!shipment || !['Scheduled', 'Picking', 'Packing', 'Ready to Ship'].includes(shipment.status) || shipment.dispatch || shipment.pickIssue) {
      return { error: 'This shipment cannot continue.' };
    }
    if (!['pick', 'pack', 'ready'].includes(draft.stage)) return { error: 'Unknown fulfillment stage.' };
    const error =
      draft.stage === 'ready'
        ? validatePacked(shipment, draft, inventoryItems)
        : draft.stage === 'pack'
        ? validatePicked(shipment, draft, inventoryItems)
        : '';
    if (error) return { error };
    const updated = {
      ...shipment,
      status: { pick: 'Picking', pack: 'Packing', ready: 'Ready to Ship' }[draft.stage],
    };
    setOutboundShipments((current) => current.map((row) => (row.id === id ? updated : row)));
    setOutboundDrafts((current) => ({ ...current, [id]: { ...draft, savedAt: new Date().toISOString() } }));
    if (shipment.status !== updated.status) {
      logEvent({
        module: 'Outbound',
        action: 'Fulfilment stage updated',
        reference: id,
        status: 'Updated',
        details: updated.status,
        changes: [{ field: 'Status', before: shipment.status, after: updated.status }],
      });
      outboundApi.updateStatus(shipment.backendId || id, updated.status).catch(() => {});
    }
    return { shipment: updated };
  }

  async function completeOutbound(id, draft) {
    const shipment = outboundShipments.find((row) => row.id === id);
    const result = shipOutbound({
      shipment,
      draft,
      inventory: inventoryItems,
      movements,
      user: effectiveManager.fullName,
      date: new Date().toISOString(),
    });
    if (result.error) return result;

    try {
      const itemsShipped = Array.isArray(draft?.items) && draft.items.length > 0
        ? draft.items
            .map((row) => {
              const item = inventoryItems.find((it) => it.sku === row.sku || (row.product_id && it.id === row.product_id));
              const qty = Number(row.fulfilled_qty ?? row.quantity ?? 0);
              return (item?.id || row.product_id) && qty > 0
                ? { product_id: item?.id || row.product_id, quantity: qty, fulfilled_qty: qty }
                : null;
            })
            .filter(Boolean)
        : (result.shipment.dispatch?.stockChanges || [])
            .map((sc) => {
              const item = inventoryItems.find((it) => it.sku === sc.sku);
              return item?.id ? { product_id: item.id, quantity: sc.before - sc.after } : null;
            })
            .filter(Boolean);

      const dispatchRes = await outboundApi.dispatchShipment(shipment.backendId || id, {
        carrier: draft.carrier || 'Express',
        tracking_number: draft.tracking || 'TRK-DEFAULT',
        items: itemsShipped,
        notes: draft.notes || `Dispatched outbound order ${id}`,
      });
      if (!dispatchRes?.success) {
        return { error: dispatchRes?.data?.message || 'Gagal menyelesaikan dispatch outbound di server.' };
      }

      setInventoryItems(result.inventory);
      setMovements(result.movements);
      setOutboundShipments((current) => current.map((row) => (row.id === id ? result.shipment : row)));
      setOutboundDrafts((current) => ({ ...current, [id]: result.draft }));
      logEvent({
        module: 'Outbound',
        action: 'Outbound shipped',
        reference: id,
        details: `${result.shipment.dispatch.units} units shipped`,
        changes: [
          { field: 'Status', before: shipment.status, after: 'Shipped' },
          ...result.shipment.dispatch.stockChanges.map((row) => ({ field: row.sku, before: row.before, after: row.after })),
        ],
      });

      await loadRemoteData();
    } catch (err) {
      console.error('Failed to sync outbound dispatch to backend:', err);
      return { error: err.message || 'Gagal terhubung ke server saat menyelesaikan outbound.' };
    }

    return result;
  }

  function reportOutboundIssue(id, issue, draft) {
    const shipment = outboundShipments.find((row) => row.id === id);
    if (!shipment || !['Picking', 'Scheduled'].includes(shipment.status) || !['Missing stock', 'Damaged stock', 'Wrong stock'].includes(issue.type) || !issue.notes.trim()) {
      return { error: 'Choose an issue type and provide notes for an active picking order.' };
    }
    const updated = {
      ...shipment,
      status: 'Issue',
      pickIssue: { ...issue, reportedAt: new Date().toISOString(), user: effectiveManager.fullName },
    };
    setOutboundShipments((current) => current.map((row) => (row.id === id ? updated : row)));
    setOutboundDrafts((current) => ({ ...current, [id]: draft }));
    logEvent({
      module: 'Outbound',
      action: 'Pick issue reported',
      reference: id,
      severity: 'Warning',
      details: issue.notes,
      changes: [{ field: 'Status', before: shipment.status, after: 'Issue' }],
    });

    outboundApi.updateStatus(shipment.backendId || id, 'Issue').catch(() => {});

    return { shipment: updated };
  }

  function reviewOutboundIssue(id, values) {
    const result = resolveOutboundIssue({
      shipment: outboundShipments.find((row) => row.id === id),
      shipments: outboundShipments,
      inventory: inventoryItems,
      draft: outboundDrafts[id],
      values,
      user: effectiveManager.fullName,
      date: new Date().toISOString(),
    });
    if (result.error) return result;
    setOutboundShipments((current) => {
      const next = current.map((row) => (row.id === id ? result.shipment : row));
      return result.backorder ? [result.backorder, ...next] : next;
    });
    if (result.draft) setOutboundDrafts((current) => ({ ...current, [id]: result.draft }));
    logEvent({
      module: 'Outbound',
      action: result.onHold ? 'Shipment held' : 'Pick issue resolved',
      reference: id,
      details: values.note,
      changes: [{ field: 'Status', before: 'Issue', after: result.shipment.status }],
    });

    const sourceShipment = outboundShipments.find((row) => row.id === id);
    outboundApi.updateStatus(sourceShipment?.backendId || id, result.shipment.status).catch(() => {});
    if (result.backorder) {
      const bo = result.backorder;
      const boItems = (bo.products || [])
        .map((p) => {
          const inv = inventoryItems.find((it) => it.sku === p.sku);
          return inv?.id ? { product_id: inv.id, quantity: Number(p.quantity) || 1 } : null;
        })
        .filter(Boolean);
      if (boItems.length > 0) {
        outboundApi.create({
          outbound_number: bo.id,
          outbound_type: bo.type || 'Customer order',
          destination: bo.destination,
          reference: bo.reference,
          scheduled_date: bo.date,
          scheduled_time: bo.time || '09:00',
          assigned_staff: bo.staff || 'Semua Staf Lapangan',
          priority: bo.priority || 'High',
          notes: bo.notes || `Backorder dari ${id}`,
          items: boItems,
        }).then(() => loadRemoteData()).catch(() => {});
      }
    }

    return result;
  }

  // Inbound Operations
  async function startInboundInspection(id, options = null) {
    const shipment = shipments.find((row) => row.id === id);
    if (!shipment) return;

    const assignedStaff = typeof options === 'object' && options?.assigned_staff ? options.assigned_staff : shipment.staff;
    const notes = typeof options === 'object' && options?.notes ? options.notes : 'Ditugaskan ke staf dok untuk inspeksi fisik & scan barcode';

    const updated = { 
      ...shipment, 
      status: 'Inspecting', 
      staff: assignedStaff, 
      assigned_staff: assignedStaff, 
      notes, 
      inspectedAt: new Date().toISOString() 
    };
    setShipments((current) => current.map((row) => (row.id === id ? updated : row)));

    try {
      await inboundApi.update(shipment.backendId || id, { assigned_staff: assignedStaff });
    } catch (apiErr) {
      console.error('Failed to sync staff to backend:', apiErr);
    }

    logEvent({
      module: 'Inbound',
      action: 'Inspection dispatched to staff',
      reference: id,
      details: `Ditugaskan ke ${assignedStaff} · ${shipment.supplier} · ${shipment.po}`,
      changes: [{ field: 'Status', before: shipment.status, after: 'Inspecting' }],
    });

    inboundApi.updateStatus(shipment.backendId || id, 'Inspecting', notes)
      .catch((err) => console.error('Failed to sync inspecting status to backend:', err));
  }

  function saveReceivingDraft(id, draft) {
    // Manager mode 100% Read-Only pada tahap inspeksi (AGENTS.md §3): simpan draft lokal saja tanpa menimpa inspector staf dok
    setReceivingDrafts((current) => ({ ...current, [id]: draft }));
  }

  async function completeReceiving(id, draft) {
    const shipment = shipments.find((row) => row.id === id);
    if (!shipment) return 'Shipment not found.';
    if (shipment.status !== 'Review' && shipment.status !== 'Inspected') {
      return 'Inbound shipment belum diinspeksi oleh staf dok. Staf dok wajib menginput kuantitas fisik dan memindai barcode unit di Mobile terlebih dahulu sebelum Manager memberikan persetujuan (ACC).';
    }
    const linkedPO = poOrders.find((row) => row.id === shipment.po);
    if (linkedPO && !preferences.warehouse?.allowPartial && inspectionSummary(draft.rows).accepted < poReceivingTotals(linkedPO).remaining) {
      return 'Partial PO receipts are disabled in Warehouse Preferences.';
    }

    const result = receiveShipment({
      shipment,
      draft,
      inventory: inventoryItems,
      movements,
      racks,
      user: effectiveManager.fullName,
      date: new Date().toISOString(),
    });
    if (result.error) return result.error;
    setInventoryItems(result.inventory);
    setMovements(result.movements);
    setRacks(result.racks);
    setShipments((current) => current.map((row) => (row.id === id ? result.shipment : row)));
    setPoOrders((current) => current.map((order) => (order.id === shipment.po ? recordPOReceipt(order, result.shipment.receipt, id) : order)));
    setReceivingDrafts((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    logEvent({
      module: 'Inbound',
      action: 'Goods received',
      reference: id,
      details: `Accepted ${result.shipment.receipt.summary.accepted} units · ${shipment.po}`,
      changes: [
        { field: 'Status', before: shipment.status, after: 'Complete' },
        ...result.shipment.receipt.stockChanges.map((row) => ({ field: row.sku, before: row.before, after: row.after })),
      ],
    });

    // Sinkronisasi ke Backend MySQL
    try {
      const itemsToReceive = (result.shipment.receipt?.stockChanges || []).map((sc) => {
        const item = inventoryItems.find((it) => it.sku === sc.sku);
        return {
          product_id: item?.id || null,
          sku: sc.sku,
          accepted_qty: sc.after - sc.before,
          notes: `Received via Inbound ${id}`,
        };
      });

      if (itemsToReceive.length > 0) {
        await inboundApi.completeReceiving(shipment.backendId || id, itemsToReceive, `Goods received for PO ${shipment.po}`);
      }

      const matchedPO = poOrders.find((row) => row.id === shipment.po);
      if (matchedPO?.backendId) {
        const updatedPO = recordPOReceipt(matchedPO, result.shipment.receipt, id);
        await purchaseOrdersApi.updateStatus(matchedPO.backendId, updatedPO.status.toLowerCase());
      }
      await loadRemoteData();
    } catch (err) {
      console.error('Failed to sync receiving to backend:', err);
    }

    return '';
  }

  function resolveIssue(id, values) {
    const shipment = shipments.find((row) => row.id === id);
    const result = resolveInboundIssue({
      shipment,
      ...values,
      inventory: inventoryItems,
      racks,
      existingDraft: receivingDrafts[id],
      user: effectiveManager.fullName,
      date: new Date().toISOString(),
    });
    if (result.error) return result;
    setShipments((current) => current.map((row) => (row.id === id ? result.shipment : row)));
    setReceivingDrafts((current) => ({ ...current, [id]: result.draft }));
    logEvent({
      module: 'Inbound',
      action: 'Receiving issue resolved',
      reference: id,
      details: result.shipment.issueResolution?.title || 'Resolution saved',
      changes: [],
    });

    inboundApi.updateStatus(shipment.backendId || id, result.shipment.status, values.note).catch(() => {});

    return result;
  }

  async function markInboundArrived(id) {
    const shipment = shipments.find((row) => row.id === id);
    if (!shipment || (shipment.status !== 'Order' && shipment.status !== 'Scheduled')) return { error: 'Only an Order / Scheduled shipment can be marked as arrived.' };
    const updated = { ...shipment, status: 'Arrived', arrivedAt: new Date().toISOString(), arrivedBy: effectiveManager.fullName };
    setShipments((current) => current.map((row) => (row.id === id && (row.status === 'Order' || row.status === 'Scheduled') ? updated : row)));
    logEvent({
      module: 'Inbound',
      action: 'Shipment arrived',
      reference: id,
      status: 'Updated',
      details: `${updated.date} · ${updated.time}`,
      changes: [
        { field: 'Status', before: shipment.status, after: updated.status },
        { field: 'Date', before: shipment.date, after: updated.date },
      ],
    });

    try {
      await inboundApi.updateStatus(shipment.backendId || id, 'Arrived');
    } catch (err) {
      console.error('Failed to sync arrived status to backend:', err);
    }

    return { shipment: updated };
  }

  async function editInboundSchedule(id, draft) {
    const shipment = shipments.find((row) => row.id === id);
    if (!shipment || (shipment.status !== 'Order' && shipment.status !== 'Scheduled')) return { error: 'Only Order / Scheduled shipments can be rescheduled.' };
    const validDate =
      /^\d{4}-\d{2}-\d{2}$/.test(draft.date) &&
      !Number.isNaN(Date.parse(draft.date)) &&
      new Date(draft.date).toISOString().slice(0, 10) === draft.date;
    const validTime = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    if (!validDate || !validTime(draft.time)) return { error: 'Choose a valid arrival date and start time.' };
    if (draft.endTime && (!validTime(draft.endTime) || draft.endTime <= draft.time)) {
      return { error: 'End time must be later than start time on the same day.' };
    }
    if (!draft.dock?.trim()) return { error: 'Enter a receiving dock.' };
    if (!draft.staff?.trim()) return { error: 'Enter an assigned staff member.' };
    const updated = {
      ...shipment,
      date: draft.date,
      time: draft.time,
      endTime: draft.endTime || '',
      dock: draft.dock.trim().toUpperCase(),
      staff: draft.staff.trim(),
      scheduleUpdatedAt: new Date().toISOString(),
    };
    setShipments((current) => current.map((row) => (row.id === id && (row.status === 'Scheduled' || row.status === 'Order') ? updated : row)));
    logEvent({
      module: 'Inbound',
      action: 'Schedule updated',
      reference: id,
      status: 'Updated',
      details: `${updated.date} · ${updated.time}`,
      changes: [
        { field: 'Status', before: shipment.status, after: updated.status },
        { field: 'Date', before: shipment.date, after: updated.date },
      ],
    });

    try {
      await inboundApi.update(shipment.backendId || id, {
        scheduled_date: draft.date,
        scheduled_time: draft.time,
        dock: draft.dock,
        assigned_staff: draft.staff,
      });
    } catch (err) {
      console.error('Failed to sync schedule update to backend:', err);
    }

    return { shipment: updated };
  }

  async function updateInboundStaff(id, assignedStaff, extra = {}) {
    const shipment = shipments.find((row) => row.id === id);
    if (!shipment) return { error: 'Shipment not found.' };

    const staffName = (assignedStaff || '').trim() || 'Semua Staf Lapangan';
    const updated = {
      ...shipment,
      ...extra,
      staff: staffName,
      assigned_staff: staffName,
      assignedStaff: staffName,
    };
    setShipments((current) => current.map((row) => (row.id === id ? updated : row)));

    try {
      await inboundApi.update(id, { assigned_staff: staffName, ...extra });
    } catch (apiErr) {
      console.error('Failed to sync staff to backend:', apiErr);
    }

    logEvent({
      module: 'Inbound',
      action: 'Staff assignment updated',
      reference: id,
      status: 'Updated',
      details: `Ditugaskan ke: ${staffName}`,
      changes: [
        { field: 'Assigned to', before: shipment.staff || shipment.assigned_staff || 'Staf Dok', after: staffName },
      ],
    });

    try {
      await inboundApi.update(shipment.backendId || id, {
        assigned_staff: staffName,
      });
    } catch (err) {
      console.error('Failed to sync staff assignment to backend:', err);
    }

    return { success: true, shipment: updated };
  }

  async function updateInboundItemStaff(id, sku, assignedStaff) {
    const shipment = shipments.find((row) => row.id === id);
    if (!shipment) return { error: 'Shipment not found.' };

    const staffName = (assignedStaff || '').trim() || 'Semua Staf Lapangan';
    let oldStaff = 'Semua Staf Lapangan';

    const updatedProducts = (shipment.products || []).map((p) => {
      if (p.sku === sku || p.code === sku) {
        oldStaff = p.assigned_staff || p.staff || shipment.staff || 'Semua Staf Lapangan';
        return { ...p, assigned_staff: staffName, staff: staffName };
      }
      return p;
    });

    const updatedItems = Array.isArray(shipment.items)
      ? shipment.items.map((it) => {
          if (it.sku === sku || it.product_sku === sku || it.code === sku) {
            return { ...it, assigned_staff: staffName, staff: staffName };
          }
          return it;
        })
      : shipment.items;

    const updated = {
      ...shipment,
      products: updatedProducts,
      items: updatedItems,
    };

    setShipments((current) => current.map((row) => (row.id === id ? updated : row)));

    try {
      await inboundApi.updateItemStaff(id, sku, staffName);
    } catch (apiErr) {
      console.error('Failed to sync item staff to backend:', apiErr);
    }

    logEvent({
      module: 'Inbound',
      action: 'Item staff assignment updated',
      reference: `${id} · ${sku}`,
      status: 'Updated',
      details: `Item ${sku} ditugaskan ke: ${staffName}`,
      changes: [
        { field: `Assigned to (${sku})`, before: oldStaff, after: staffName },
      ],
    });

    return { success: true, shipment: updated };
  }

  async function createInbound(draft) {
    if (!poOrders.some((row) => row.id === draft.po && row.status === 'Approved') || shipments.some((row) => row.po === draft.po))
      return null;
    const nextNumber = Math.max(1000, ...shipments.map((row) => Number(String(row.id).replace('INB-', '')) || 0)) + 1;
    const generatedId = `INB-${nextNumber}`;
    const shipment = {
      ...draft,
      scheduledAt: new Date().toISOString(),
      scheduledBy: effectiveManager.fullName,
      carrier: (draft.carrier || '').trim(),
      reference: (draft.reference || '').trim(),
      id: generatedId,
    };
    setShipments((current) => [shipment, ...current]);
    logEvent({
      module: 'Inbound',
      action: 'Inbound created',
      reference: shipment.id,
      details: `${shipment.po} · ${shipment.units} units`,
      changes: [{ field: 'Status', before: 'Not created', after: 'Order' }],
    });

    try {
      const matchedPO = poOrders.find((row) => row.id === draft.po);
      const poProducts = matchedPO?.products || draft.products || [];
      const res = await inboundApi.create({
        inbound_number: generatedId,
        purchase_order_id: matchedPO?.backendId || (matchedPO ? Number(String(matchedPO.id).replace(/\D/g, '')) : null),
        po_number: draft.po,
        supplier_id: matchedPO?.supplier_id || null,
        supplier_name: draft.supplier,
        scheduled_date: draft.date,
        scheduled_time: draft.time,
        dock: draft.dock,
        assigned_staff: draft.staff,
        carrier: draft.carrier,
        reference: draft.reference,
        units: draft.units,
        items_count: draft.items || poProducts.length || 1,
        items: poProducts.map((p) => {
          const invItem = inventoryItems.find((it) => it.sku === (p.code || p.sku));
          return {
            product_id: invItem?.id || p.id || 1,
            quantity: p.quantity || p.ordered || 0,
            notes: `Item from ${draft.po}`,
          };
        }),
      });
      if (res.success && res.data?.shipmentId) {
        setShipments((current) =>
          current.map((row) => (row.id === generatedId ? { ...row, backendId: res.data.shipmentId } : row))
        );
      }
    } catch (err) {
      console.error('Failed to sync inbound creation to backend:', err);
    }

    return shipment;
  }

  function signOut(reason = 'manual') {
    try { localStorage.removeItem('susuno_demo_mode'); } catch (_) {}
    clearAuthSession();
    logEvent({
      module: 'Authentication',
      action: reason === 'idle' ? 'Session expired' : 'Signed out',
      reference: 'Session',
      details: reason === 'idle' ? 'Frontend inactivity timeout reached' : 'Frontend session signed out',
    });
    setSecurity(null);
    setManager(null);
    setStep('signin');
  }

  async function saveProduct(draft) {
    const original = inventoryItems.find((row) =>
      draft.id != null ? String(row.id) === String(draft.id) : row.sku === draft.sku
    );
    const updated = new Date().toISOString().slice(0, 16);
    const { reason, ...item } = draft;
    const matchRow = (row) => (
      original?.id != null
        ? String(row.id) === String(original.id)
        : row.sku === item.sku
    );
    const changes = ['name', 'sku', 'category', 'current', 'reorder', 'price', 'rack', 'supplier', 'barcode']
      .filter((key) => original && original[key] !== item[key])
      .map((key) => ({ field: key, before: original[key], after: item[key] }));
    if (changes.length) {
      logEvent({
        module: 'Inventory',
        action: original?.current !== item.current ? 'Stock adjusted' : 'Product updated',
        reference: item.sku,
        status: 'Updated',
        details: `${item.name} · ${reason || 'Product fields updated'}`,
        changes,
      });
    }
    const nextStatus = stockStatus({ current: item.current, reorder: item.reorder });
    setInventoryItems((current) => current.map((row) => (matchRow(row) ? { ...item, status: nextStatus, updated } : row)));
    if (original && original.current !== item.current) {
      setMovements((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          sku: item.sku,
          category: item.category,
          date: updated,
          type: 'Stock adjustment',
          reference: `ADJ-${Date.now()}`,
          before: original.current,
          change: item.current - original.current,
          after: item.current,
          rack: item.rack,
          user: effectiveManager.fullName,
          reason: (reason || '').trim(),
          warehouse: item.warehouse,
        },
      ]);
    }

    const targetId = original?.id ?? item.id ?? null;

    try {
      if (targetId) {
        let finalImageUrl = item.image_url !== undefined ? item.image_url : (original?.image_url || null);
        if (finalImageUrl && finalImageUrl.startsWith('data:image')) {
          try {
            const upRes = await uploadApi.uploadImage(finalImageUrl, 'products', item.sku);
            if (upRes.success && upRes.url) {
              finalImageUrl = upRes.url;
            }
          } catch (upErr) {
            console.warn('Upload image warning:', upErr);
          }
        }

        const matchedSup = item.supplier
          ? suppliersList.find((s) => String(s.name || '').toLowerCase() === String(item.supplier).toLowerCase())
          : null;

        await productsApi.update(targetId, {
          name: item.name,
          sku: item.sku,
          category_id: item.category_id !== undefined ? item.category_id : original?.category_id,
          supplier_id: item.supplier_id !== undefined ? item.supplier_id : (matchedSup?.id || original?.supplier_id),
          unit: item.unit || original?.unit,
          weight: item.weight !== undefined ? (item.weight ? Number(item.weight) : null) : (original?.weight ? Number(original.weight) : null),
          weight_unit: item.weight_unit || original?.weight_unit || 'kg',
          stock_quantity: original?.current ?? item.current ?? 0,
          reorder_level: item.reorder !== undefined ? Number(item.reorder) : original?.reorder,
          price: item.price !== undefined ? item.price : original?.price,
          cost_price: item.cost_price !== undefined ? item.cost_price : original?.cost_price,
          location_id: item.location_id !== undefined ? item.location_id : original?.location_id,
          image_url: finalImageUrl,
          description: item.notes || item.description !== undefined ? (item.notes || item.description) : (original?.description || ''),
        });
        if (item.rack && original && item.rack !== original.rack && item.rack !== 'Unassigned') {
          await productsApi.updateLocation(targetId, item.rack);
        }
        if (original && original.current !== item.current) {
          await productsApi.adjustStock(targetId, item.current, reason || 'Penyesuaian stok dari Web Console');
        }
        await loadRemoteData();
      } else {
        let finalImageUrl = item.image_url || null;
        if (finalImageUrl && finalImageUrl.startsWith('data:image')) {
          try {
            const upRes = await uploadApi.uploadImage(finalImageUrl, 'products', item.sku);
            if (upRes.success && upRes.url) {
              finalImageUrl = upRes.url;
            }
          } catch (upErr) {
            console.warn('Upload image warning:', upErr);
          }
        }

        const res = await productsApi.create({
          name: item.name,
          sku: item.sku,
          category_id: item.category_id,
          supplier_id: item.supplier_id,
          stock_quantity: item.current || 0,
          price: item.price || 0,
          cost_price: item.cost_price ?? item.price ?? 0,
          unit: item.unit || 'pcs',
          weight: item.weight ? Number(item.weight) : null,
          weight_unit: item.weight_unit || 'kg',
          location_id: item.location_id || 1,
          image_url: finalImageUrl,
          description: item.notes || item.description || '',
        });
        if (res.success && res.data?.productId) {
          setInventoryItems((current) =>
            current.map((row) => (row.sku === item.sku ? { ...row, id: res.data.productId, image_url: finalImageUrl } : row))
          );
        }
      }
    } catch (err) {
      console.error('Failed to sync product to backend:', err);
      if (original) {
        setInventoryItems((current) => current.map((row) => (matchRow(row) ? original : row)));
      }
      throw err;
    }
  }

  function backToSignIn(email = recoveryEmail) {
    setLoginEmail(email);
    setResetExpiresAt(0);
    setStep('signin');
  }

  function sendResetLink(email) {
    setRecoveryEmail(email);
    setResetExpiresAt(Date.now() + 15 * 60 * 1000);
    setStep('reset-link-sent');
  }

  function continueFromManager(data) {
    setManager(data);
    setStep('warehouse');
  }

  function backToManager(data) {
    setWarehouse(data);
    setStep('manager');
  }

  function continueFromWarehouse(data) {
    setWarehouseDirectory((current) => [...current.filter((row) => row.warehouseName !== data.warehouseName), { ...data }]);
    setPreferences((current) => ({ ...current, warehouse: { ...current.warehouse, name: data.warehouseName } }));
    setWarehouse(data);
    setStep('security');
  }

  function backToWarehouse(data) {
    setSecurity(data);
    setStep('warehouse');
  }

  function changeEmail(data) {
    setSecurity(data);
    setStep('manager');
  }

  async function handleSignIn(credentials) {
    const email = credentials.email.toLowerCase();
    const result = await authApi.login(credentials);

    if (result.success) {
      try {
        localStorage.removeItem('susuno_demo_mode');
      } catch (_) {}
      setManager(mapSessionManager(result.user));
      setLoginEmail(result.user.email);
      failedSignIns.current[email] = 0;
      logEvent({
        module: 'Authentication',
        action: 'Signed in',
        reference: 'Session',
        details: `Manager ${result.user.name} logged in via backend API`,
      });
      if (preferences.security?.twoStep) {
        setStep('manager-verification');
      } else {
        finishSignIn();
      }
      return { success: true };
    }

    // Demo fallback hanya untuk akun demo khusus saat server offline
    if (email === 'demo@warehouse.com' && result.status !== 401 && result.status !== 403) {
      const demoUser = { fullName: 'Manager Utama', name: 'Manager Utama', email: 'demo@warehouse.com', role: 'manager' };
      try {
        localStorage.setItem('susuno_demo_mode', 'true');
      } catch (_) {}
      setAuthSession('demo_token', demoUser);
      setManager(demoUser);
      setLoginEmail('demo@warehouse.com');
      finishSignIn();
      return { success: true };
    }

    if (result.status === 401 || result.status === 403) {
      failedSignIns.current[email] = (failedSignIns.current[email] || 0) + 1;
      logEvent({
        module: 'Authentication',
        action: 'Login failed',
        user: 'Unauthenticated',
        reference: 'Sign in',
        status: 'Failure',
        severity: failedSignIns.current[email] >= 3 ? 'Critical' : 'Warning',
        details: result.message || `Failed sign-in attempt ${failedSignIns.current[email]} for this session identity`,
        changes: [],
      });
      return { success: false, message: result.message };
    }

    failedSignIns.current[email] = (failedSignIns.current[email] || 0) + 1;
    return {
      success: false,
      message: result.message || 'auth.invalidCredentials',
    };
  }

  // 2. View Routing
  const renderCurrentView = () => {
    if (step === 'manager-verification') {
      return <SessionVerification onVerify={finishSignIn} onCancel={() => setStep('signin')} />;
    }

    if (step === 'warehouse-layout') {
      return (
        <LayoutErrorBoundary onBack={() => navigatePage('dashboard')}>
          <React.Suspense
            fallback={
              <div className="warehouse-layout-container">
                <div className="layout-state-banner">
                  <div className="layout-state-spinner"></div>
                  <p style={{ fontWeight: 600, color: '#2e5b32' }}>Memuat Warehouse Layout...</p>
                </div>
              </div>
            }
          >
            <WarehouseLayoutPage
              warehouseId={effectiveWarehouse?.id ?? null}
              warehouse={effectiveWarehouse}
              manager={effectiveManager}
              onNavigate={(target, ...rest) => {
                loadRemoteData();
                navigatePage(target, ...rest);
              }}
              onBack={() => {
                loadRemoteData();
                navigatePage('dashboard');
              }}
            />
          </React.Suspense>
        </LayoutErrorBoundary>
      );
    }

  if (step === 'staff-management') {
    return (
      <StaffManagement
        key={managementVisit}
        initialStaffId={staffRequest}
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        staff={staffAccounts}
        warehouses={assignedWarehouses}
        regional={preferences.appearance}
        onNavigate={navigatePage}
        onSignOut={signOut}
        onCreate={createStaff}
        onEdit={editStaff}
        onReset={resetStaff}
        onSuspend={suspendStaff}
      />
    );
  }

  if (step === 'settings') {
    return (
      <Settings
        key={managementVisit}
        initialView={settingsView}
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        preferences={preferences}
        warehouses={assignedWarehouses}
        onNavigate={navigatePage}
        onSignOut={signOut}
        onSaveProfile={saveManagerProfile}
        onSaveWarehouseDetails={saveWarehouseDetails}
        onSavePreferences={savePreferences}
        onChangePassword={changeManagerPassword}
        onRevokeSessions={revokeOtherSessions}
        otherSessions={otherSessions}
        currentSession={{
          startedAt: sessionStartedAt,
          passwordChangedAt,
          browser:
            (navigator.userAgent.includes('Edg/')
              ? 'Edge'
              : navigator.userAgent.includes('Chrome/')
              ? 'Chrome'
              : navigator.userAgent.includes('Firefox/')
              ? 'Firefox'
              : 'Browser') +
            ' · ' +
            (navigator.userAgent.includes('Windows')
              ? 'Windows'
              : navigator.userAgent.includes('Android')
              ? 'Android'
              : navigator.userAgent.includes('Mac')
              ? 'macOS'
              : 'Current device'),
        }}
        securityEvents={auditEvents.filter(
          (row) =>
            row.module === 'Authentication' ||
            (row.module === 'Settings' && ['Password changed', 'Two-step verification updated', 'Demo sessions removed'].includes(row.action))
        )}
      />
    );
  }

  if (step === 'dashboard') {
    return (
      <Dashboard
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        inventory={inventoryItems}
        movements={movements}
        shipments={shipments}
        orders={poOrders}
        regional={preferences.appearance}
        onNavigate={navigatePage}
        onSignOut={signOut}
      />
    );
  }

  if (step === 'reports') {
    return (
      <Reports
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        items={inventoryItems}
        movements={movements}
        orders={poOrders}
        onNavigate={navigatePage}
        onSignOut={signOut}
        onAudit={auditExport('Reports')}
        onMovements={() => {
          setReportSku(null);
          setReportReference(null);
          setReportOrigin('reports');
          setStep('movement-reports');
        }}
      />
    );
  }

  if (step === 'audit-trail') {
    return (
      <AuditTrail
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        events={auditEvents}
        loading={auditStatus.loading}
        error={auditStatus.error}
        onReload={loadRemoteData}
        onNavigate={navigatePage}
        onSignOut={signOut}
        onAudit={auditExport('Audit Trail')}
        onOpenReference={openAuditReference}
      />
    );
  }

  if (step === 'purchase-orders') {
    return (
      <PurchaseOrders
        initialOrderId={poRequest}
        initialSupplier={poSupplierRequest}
        initialDraft={poDraftRequest}
        onConsumeDraft={() => setPoDraftRequest(null)}
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        orders={poOrders}
        inventory={inventoryItems}
        suppliers={suppliersList}
        onDecide={decidePO}
        onCreate={createPO}
        racks={sortedRacks}
        shipments={shipments}
        onReceive={receivePO}
        onRevise={revisePO}
        onOpenInbound={openPOInbound}
        onMovements={(reference) => {
          setReportOrigin(null);
          setReportSku(null);
          setReportReference(reference);
          setStep('movement-reports');
        }}
        onNavigate={navigatePage}
        onSignOut={signOut}
      />
    );
  }

  if (step === 'suppliers') {
    return (
      <Suppliers
        initialSupplier={supplierRequest}
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        suppliers={suppliersList}
        inventory={inventoryItems}
        orders={poOrders}
        onCreateSupplier={createSupplier}
        onUpdateSupplier={updateSupplier}
        onDeleteSupplier={deleteSupplier}
        onRegisterCatalogItem={registerCatalogProduct}
        onUpdateProduct={saveProduct}
        onDeleteProduct={deleteProduct}
        onNavigate={navigatePage}
        onSignOut={signOut}
      />
    );
  }

  if (step === 'buyers') {
    return (
      <Buyers
        initialBuyer={buyerRequest}
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        buyers={buyersList}
        outboundShipments={outboundShipments}
        onCreateBuyer={createBuyer}
        onUpdateBuyer={updateBuyer}
        onDeleteBuyer={deleteBuyer}
        onNavigate={navigatePage}
        onSignOut={signOut}
      />
    );
  }

  if (step === 'ai-insight') {
    return (
      <AIInsight
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        items={inventoryItems}
        movements={movements}
        onReview={reviewInsight}
        onCreatePO={createPOFromInsight}
        onNavigate={navigatePage}
        onSignOut={signOut}
      />
    );
  }

  if (step === 'outbound') {
    return (
      <Outbound
        initialShipmentId={outboundRequest}
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        shipments={outboundShipments}
        inventory={inventoryItems}
        drafts={outboundDrafts}
        onSaveDraft={saveOutboundDraft}
        onAdvance={advanceOutbound}
        onShip={completeOutbound}
        onReportIssue={reportOutboundIssue}
        onResolveIssue={reviewOutboundIssue}
        onViewMovements={(reference) => {
          setReportOrigin(null);
          setReportSku(null);
          setReportReference(reference);
          setStep('movement-reports');
        }}
        onCreate={createOutbound}
        onStartPicking={startOutboundPicking}
        onUpdateStaff={updateOutboundStaff}
        staffAccounts={staffAccounts}
        onNavigate={navigatePage}
        onSignOut={signOut}
      />
    );
  }

  if (step === 'inbound') {
    return (
      <Inbound
        initialShipmentId={inboundRequest}
        purchaseOrders={poOrders}
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        shipments={shipments}
        movements={movements}
        inventory={inventoryItems}
        racks={sortedRacks}
        staffAccounts={staffAccounts}
        receivingDrafts={receivingDrafts}
        onSaveDraft={saveReceivingDraft}
        onInspect={startInboundInspection}
        onCompleteReceiving={completeReceiving}
        onResolveIssue={resolveIssue}
        onUpdateStaff={updateInboundStaff}
        onUpdateItemStaff={updateInboundItemStaff}
        onViewMovements={(reference) => {
          setReportOrigin(null);
          setReportSku(null);
          setReportReference(reference);
          setStep('movement-reports');
        }}
        onCreate={createInbound}
        onMarkArrived={markInboundArrived}
        onEditSchedule={editInboundSchedule}
        onNavigate={navigatePage}
        onSignOut={signOut}
      />
    );
  }

  if (step === 'inventory') {
    return (
      <Inventory
        initialRequest={inventoryRequest}
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        items={inventoryItems}
        shipments={shipments}
        movements={movements}
        onSave={saveProduct}
        onNavigate={navigatePage}
        onReport={(sku) => {
          setReportOrigin(null);
          setReportReference(null);
          setReportSku(sku);
          setStep('movement-reports');
        }}
        onSignOut={signOut}
      />
    );
  }

  if (step === 'movement-reports') {
    return (
      <StockMovementReports
        reportOrigin={reportOrigin}
        key={`${reportSku || 'all'}-${reportReference || 'all'}`}
        reference={reportReference}
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        items={inventoryItems}
        movements={movements}
        sku={reportSku}
        onBack={() =>
          setStep(
            reportOrigin === 'reports'
              ? 'reports'
              : reportReference?.startsWith('OUT-')
              ? 'outbound'
              : reportReference
              ? 'inbound'
              : 'inventory'
          )
        }
        onNavigate={navigatePage}
        onSignOut={signOut}
      />
    );
  }

  if (step === 'forgot') {
    return (
      <ForgotPassword
        initialEmail={recoveryEmail}
        onLinkSent={({ email, expiresAt, devResetUrl: fallbackUrl }) => {
          setRecoveryEmail(email || '');
          setResetExpiresAt(expiresAt || Date.now() + 15 * 60 * 1000);
          setDevResetUrl(fallbackUrl || '');
          setStep('reset-link-sent');
        }}
        onBack={(email) => {
          setLoginEmail(email || '');
          setStep('signin');
        }}
      />
    );
  }

  if (step === 'reset-link-sent') {
    return (
      <ResetLinkSent
        email={recoveryEmail}
        expiresAt={resetExpiresAt}
        devResetUrl={devResetUrl}
        onResend={async () => {
          if (!recoveryEmail) return false;
          const res = await authApi.sendManagerResetLink(recoveryEmail);
          if (res.success) {
            setResetExpiresAt(res.expiresAt || Date.now() + 15 * 60 * 1000);
            setDevResetUrl(res.devResetUrl || '');
            return true;
          }
          return false;
        }}
        onOpenReset={(url) => {
          try {
            const parsed = new URL(url, window.location.origin);
            const tok = parsed.searchParams.get('token') || '';
            if (tok) setResetToken(tok);
          } catch {}
          setStep('reset-password');
        }}
        onBack={backToSignIn}
      />
    );
  }

  if (step === 'reset-password') {
    return (
      <ResetPassword
        token={resetToken}
        expiresAt={resetExpiresAt}
        onUpdated={() => {
          setResetExpiresAt(0);
          setResetToken('');
          setDevResetUrl('');
          if (typeof window !== 'undefined' && window.location.search) {
            window.history.replaceState({}, '', window.location.pathname);
          }
          setStep('password-updated');
        }}
        onExpired={() => setStep('forgot')}
      />
    );
  }

  if (step === 'password-updated') {
    return <PasswordUpdated onSignIn={() => backToSignIn()} />;
  }

  if (step === 'landing') {
    return (
      <Landing
        isLoggedIn={Boolean(manager)}
        onOpenSignIn={() => setStep('signin')}
        onOpenSignUp={() => setStep('manager')}
        onOpenDashboard={() => setStep('dashboard')}
      />
    );
  }

  if (step === 'signin') {
    return (
      <SignIn
        initialEmail={loginEmail || manager?.email || ''}
        onCreateAccount={() => setStep('manager')}
        onForgotPassword={(email) => {
          setRecoveryEmail(email || '');
          setStep('forgot');
        }}
        onSignIn={handleSignIn}
      />
    );
  }

  if (step === 'security') {
    return (
      <SecuritySetup
        initialData={security}
        onBack={backToWarehouse}
        email={manager?.email ?? ''}
        onChangeEmail={changeEmail}
        manager={effectiveManager}
        warehouse={effectiveWarehouse}
        onSignIn={() => {
          setSecurity(null);
          setLoginEmail(manager?.email ?? '');
          setStep('signin');
        }}
      />
    );
  }

  if (step === 'warehouse') {
    return (
      <WarehouseSetup
        initialData={warehouse}
        onBack={backToManager}
        onContinue={continueFromWarehouse}
      />
    );
  }

    return <SignUp initialData={manager} onContinue={continueFromManager} onSignIn={() => setStep('signin')} />;
  };

  const isAuthStep = AUTH_STEPS.includes(step);

  return (
    <HeaderNotificationContext.Provider value={{ shipments, onNavigate: navigatePage }}>
      {renderCurrentView()}
      {!isAuthStep && <AIChatbotWidget />}
    </HeaderNotificationContext.Provider>
  );
}

import React, { useRef, useState, useEffect } from 'react';
import Icon from './DashboardIcon.jsx';
import { useI18n } from '../i18n/I18nContext.jsx';

const links = [
  ['Dashboard', 'grid', 'nav.dashboard'],
  ['Warehouse Layout', 'map', 'nav.warehouseLayout'],
  ['Inventory', 'box', 'nav.inventory'],
  ['Inbound', 'inbound', 'nav.inbound'],
  ['Outbound', 'outbound', 'nav.outbound'],
  ['AI Insight', 'chart', 'nav.aiInsight'],
  ['Purchase Orders', 'file', 'nav.purchaseOrders'],
  ['Suppliers', 'users', 'nav.suppliers'],
  ['Buyers', 'buyer', 'nav.buyers'],
  ['Reports', 'report', 'nav.reports'],
  ['Audit Trail', 'history', 'nav.auditTrail'],
  ['Staff Management', 'users', 'nav.staffManagement'],
  ['Settings', 'settings', 'nav.settings'],
];

// Persistent module-level memory to remember position across page unmounts
let lastKnownPage = null;
let lastKnownTop = null;
let lastKnownHeight = 58;

try {
  const savedPage = sessionStorage.getItem('susuno_sidebar_page');
  const savedTop = sessionStorage.getItem('susuno_sidebar_top');
  const savedHeight = sessionStorage.getItem('susuno_sidebar_height');
  if (savedPage) lastKnownPage = savedPage;
  if (savedTop !== null && !isNaN(parseFloat(savedTop))) lastKnownTop = parseFloat(savedTop);
  if (savedHeight !== null && !isNaN(parseFloat(savedHeight))) lastKnownHeight = parseFloat(savedHeight);
} catch {}

export default function DashboardSidebar({ warehouseName, onNavigate, open, onClose, activePage = 'Dashboard' }) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      const saved = localStorage.getItem('susuno_sidebar_collapsed');
      if (saved === 'true') return true;
      if (saved === 'false') return false;
      if (typeof window !== 'undefined' && window.innerWidth <= 1024 && window.innerWidth > 720) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onResize = () => {
      const w = window.innerWidth;
      try {
        if (localStorage.getItem('susuno_sidebar_collapsed') !== null) return;
      } catch {}
      setCollapsed(w <= 1024 && w > 720);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('susuno_sidebar_collapsed', String(next));
      } catch {}
      window.dispatchEvent(new CustomEvent('susuno:sidebar-toggle', { detail: { collapsed: next } }));
      return next;
    });
  };

  useEffect(() => {
    const onSet = (e) => {
      const next = Boolean(e?.detail?.collapsed);
      setCollapsed(next);
      try {
        localStorage.setItem('susuno_sidebar_collapsed', String(next));
      } catch {}
      window.dispatchEvent(new CustomEvent('susuno:sidebar-toggle', { detail: { collapsed: next } }));
    };
    window.addEventListener('susuno:sidebar-set', onSet);
    return () => window.removeEventListener('susuno:sidebar-set', onSet);
  }, []);
  const [hoveredItem, setHoveredItem] = useState(null);
  const itemRefs = useRef({});

  useEffect(() => {
    const onAutoCollapse = () => {
      setCollapsed(true);
      try {
        localStorage.setItem('susuno_sidebar_collapsed', 'true');
      } catch {}
      window.dispatchEvent(new CustomEvent('susuno:sidebar-toggle', { detail: { collapsed: true } }));
    };
    window.addEventListener('susuno:collapse-sidebar', onAutoCollapse);
    return () => window.removeEventListener('susuno:collapse-sidebar', onAutoCollapse);
  }, []);
  // Mulai dari posisi menu sebelumnya agar animasi meluncur dari menu asal (bukan selalu dari atas)
  const [pillStyle, setPillStyle] = useState(() => ({
    top: lastKnownTop !== null ? lastKnownTop : 0,
    height: lastKnownHeight || 58,
    visible: lastKnownTop !== null,
    duration: 0,
  }));

  useEffect(() => {
    let timerId;

    const updatePill = () => {
      const currentIndex = links.findIndex(([l]) => l === activePage);
      const el = itemRefs.current[activePage];
      if (!el || currentIndex === -1) return;

      const isFirstVisit = lastKnownTop === null;
      const isSamePage = lastKnownPage === activePage;
      const prevIndex = lastKnownPage ? links.findIndex(([l]) => l === lastKnownPage) : -1;
      const delta = prevIndex !== -1 ? Math.abs(currentIndex - prevIndex) : 1;
      // Kecepatan adaptif: dekat (delta 1) santai (~0.26s), jauh (delta 5-10) lebih cepat & gesit (~0.35s - 0.46s)
      const duration = (isFirstVisit || isSamePage) ? 0 : 0.24 + Math.min(delta, 10) * 0.022;

      const applyTargetPosition = () => {
        setPillStyle({
          top: el.offsetTop,
          height: el.offsetHeight,
          visible: true,
          duration,
        });

        lastKnownPage = activePage;
        lastKnownTop = el.offsetTop;
        lastKnownHeight = el.offsetHeight;

        try {
          sessionStorage.setItem('susuno_sidebar_page', activePage);
          sessionStorage.setItem('susuno_sidebar_top', String(el.offsetTop));
          sessionStorage.setItem('susuno_sidebar_height', String(el.offsetHeight));
        } catch {}
      };

      if (isFirstVisit || isSamePage) {
        applyTargetPosition();
      } else {
        // Beri 1 frame agar browser me-render posisi awal (dari menu sebelumnya) sebelum meluncur ke menu baru
        timerId = setTimeout(applyTargetPosition, 25);
      }
    };

    updatePill();
    window.addEventListener('resize', updatePill);

    return () => {
      if (timerId) clearTimeout(timerId);
      window.removeEventListener('resize', updatePill);
    };
  }, [activePage, open]);

  return <>
    {open && <button className="dashboard-backdrop" aria-label="Close navigation" onClick={onClose} />}
    <aside
      className={`dashboard-sidebar${open ? ' is-open' : ''}${collapsed ? ' is-collapsed' : ''}`}
      style={{
        transition: 'width 0.22s ease, min-width 0.22s ease, padding 0.22s ease',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        ...(collapsed ? { width: '72px', minWidth: '72px', paddingLeft: '8px', paddingRight: '8px' } : {}),
      }}
    >
      <button
        type="button"
        className="dashboard-logo-button"
        onClick={toggleCollapsed}
        title={collapsed ? 'Perbesar Sidebar' : 'Perkecil Sidebar'}
        aria-label={collapsed ? 'Perbesar Sidebar' : 'Perkecil Sidebar'}
        style={{
          background: 'transparent',
          border: 'none',
          padding: 0,
          width: '100%',
          height: '44px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-start',
          gap: '12px',
          cursor: 'pointer',
          margin: '0 0 8px 6px',
        }}
      >
        <span
          style={{
            background: 'rgba(255, 255, 255, 0.92)',
            borderRadius: '10px',
            padding: '6px',
            width: '44px',
            height: '44px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 2px 8px rgba(0,0,0,0.18)',
            flexShrink: 0,
          }}
        >
          <img src="/assets/susuno-logo.png" alt="SUSUNO" style={{ width: '32px', height: '32px', objectFit: 'contain' }} />
        </span>
        <span style={{ color: '#ffffff', fontSize: '1.45rem', fontWeight: 800, letterSpacing: '0.1em', lineHeight: 1, opacity: collapsed ? 0 : 1, transition: 'opacity 0.15s ease', pointerEvents: 'none' }}>
          SUSUNO
        </span>
      </button>
      <nav aria-label="Warehouse navigation" style={{ position: 'relative' }}>
        <div
          className="nav-indicator-pill"
          style={{
            transform: `translateY(${pillStyle.top}px)`,
            height: `${pillStyle.height}px`,
            ...(collapsed ? { left: '-8px', right: '-8px', width: 'auto' } : {}),
            opacity: pillStyle.visible ? 1 : 0,
            transition: pillStyle.duration > 0
              ? `transform ${pillStyle.duration}s cubic-bezier(0.22, 1, 0.36, 1), height ${pillStyle.duration}s ease, opacity 0.2s ease`
              : 'opacity 0.2s ease',
          }}
          aria-hidden="true"
        >
          <div key={activePage} className="nav-indicator-pulse" />
        </div>
        {links.map(([routeKey, icon, i18nKey]) => {
          const displayLabel = t(i18nKey);
          return (
            <button
              key={routeKey}
              ref={(node) => { if (node) itemRefs.current[routeKey] = node; }}
              type="button"
              className={routeKey === activePage ? 'nav-active' : ''}
              aria-current={routeKey === activePage ? 'page' : undefined}
              style={collapsed ? { width: '100%', height: '44px', justifyContent: 'flex-start', paddingLeft: '16px', paddingRight: '16px', overflow: 'hidden', whiteSpace: 'nowrap' } : { height: '44px', whiteSpace: 'nowrap' }}
              onMouseEnter={(e) => {
                if (!collapsed) return;
                const rect = e.currentTarget.getBoundingClientRect();
                setHoveredItem({ label: displayLabel, top: rect.top + rect.height / 2, left: rect.right + 10 });
              }}
              onMouseLeave={() => setHoveredItem(null)}
              onClick={() => { onNavigate(routeKey); onClose?.(); }}
            >
              <Icon name={icon} />
              <span style={{ opacity: collapsed ? 0 : 1, transition: 'opacity 0.15s ease' }}>{displayLabel}</span>
            </button>
          );
        })}
      </nav>
      <div
        className="dashboard-warehouse"
        title={collapsed ? warehouseName : undefined}
        style={{ cursor: 'default', ...(collapsed ? { justifyContent: 'center', paddingLeft: 0, paddingRight: 0 } : {}) }}
      >
        <Icon name="pin" />
        <strong style={{ opacity: collapsed ? 0 : 1, transition: 'opacity 0.15s ease' }}>{warehouseName}</strong>
      </div>
    </aside>
    {collapsed && hoveredItem && (
      <>
        <style>{`
          @keyframes susunoTooltipIn {
            from { opacity: 0; transform: translate(-6px, -50%); }
            to { opacity: 1; transform: translate(0, -50%); }
          }
        `}</style>
        <div
          role="tooltip"
          style={{
            position: 'fixed',
            top: `${hoveredItem.top}px`,
            left: `${hoveredItem.left}px`,
            transform: 'translateY(-50%)',
            background: '#f0fdf4',
            color: '#191d17',
            border: '1px solid #cbd5e1',
            borderRadius: '8px',
            padding: '5px 11px',
            fontSize: '0.76rem',
            fontWeight: 600,
            whiteSpace: 'nowrap',
            boxShadow: '0 4px 12px rgba(15, 23, 42, 0.12)',
            pointerEvents: 'none',
            zIndex: 2000,
            animation: 'susunoTooltipIn 0.14s ease-out',
          }}
        >
          {hoveredItem.label}
        </div>
      </>
    )}
  </>;
}

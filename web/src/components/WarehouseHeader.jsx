import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import Icon from "./DashboardIcon.jsx";
import { useI18n } from "../i18n/I18nContext.jsx";
import LanguageSwitcher from "../i18n/LanguageSwitcher.jsx";
import { setSystemTimeFromWib, resetSystemTime, hasSystemTimeOverride } from "../utils/timeOverride.js";

export const HeaderNotificationContext = createContext({
  shipments: [],
  onNavigate: null,
});

export default function WarehouseHeader({
  manager,
  search = "",
  onSearch = () => {},
  onMenu = () => {},
  onSignOut = () => {},
  searchRef,
  onAlerts,
  onViewProfile,
  onNavigate,
  shipments,
  searchPlaceholder = "Search SKU, product or rack...",
  searchLabel = "Search SKU, product or rack",
  regional = null,
}) {
  const headerCtx = useContext(HeaderNotificationContext);
  const effectiveShipments = Array.isArray(shipments) ? shipments : (headerCtx?.shipments || []);
  const effectiveNavigate = onNavigate || headerCtx?.onNavigate;
  const { t, locale } = useI18n();
  const activeTimeZone = regional?.timeZone || "Asia/Jakarta";
  const effectiveSearchPlaceholder = searchPlaceholder === "Search SKU, product or rack..." ? t("topbar.searchPlaceholder") : searchPlaceholder;
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [clockOpen, setClockOpen] = useState(false);
  const [clockInput, setClockInput] = useState("09:00:00");
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const formatWibClock = () =>
    new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZone: activeTimeZone
    }).format(new Date());
  const [time, setTime] = useState(formatWibClock);
  const localSearchRef = useRef(null);
  const inputRef = searchRef || localSearchRef;

  useEffect(() => {
    const syncClock = () => setTime(formatWibClock());
    const timer = setInterval(syncClock, 1000);
    window.addEventListener("susuno:time-changed", syncClock);
    return () => {
      clearInterval(timer);
      window.removeEventListener("susuno:time-changed", syncClock);
    };
  }, []);

  const inspected = effectiveShipments.filter((s) => ['Review', 'Inspected'].includes(s.status));
  const arrived = effectiveShipments.filter((s) => s.status === 'Arrived');
  const totalNotifs = inspected.length + arrived.length;

  useEffect(() => {
    const shortcut = (event) => {
      if (event.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName) && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [inputRef]);

  const displayName = manager?.fullName || manager?.name || "Manager";
  const name = displayName.trim().split(/\s+/)[0] || "Manager";

  function handleOpenShipment(shipmentId) {
    setNotificationsOpen(false);
    if (effectiveNavigate) {
      effectiveNavigate('inbound', { id: shipmentId });
    } else {
      window.location.href = `/inbound?id=${encodeURIComponent(shipmentId)}`;
    }
  }

  return (
    <header className={`dashboard-topbar${isScrolled ? " is-scrolled" : ""}`}>
      <button className="dashboard-mobile-menu" aria-label={t("topbar.openNav")} onClick={onMenu}>
        <Icon name="menu" />
      </button>

      <div className="dashboard-search">
        <Icon name="search" />
        <label className="sr-only" htmlFor="warehouse-search">{searchLabel === "Search SKU, product or rack" ? t("topbar.searchLabel") : searchLabel}</label>
        <input ref={inputRef} id="warehouse-search" placeholder={effectiveSearchPlaceholder} value={search} onChange={(event) => onSearch(event.target.value)} />
        <kbd>/</kbd>
      </div>

      <LanguageSwitcher compact />

      <div className="topbar-date-warehouse">
        <span>{new Intl.DateTimeFormat(locale, { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: activeTimeZone }).format(new Date())}</span>
      </div>

      <div style={{ position: 'relative' }}>
        <button
          type="button"
          className="dashboard-live-clock"
          title={t("topbar.changeSystemTime")}
          onClick={() => {
            setClockInput(String(time).replaceAll(".", ":"));
            setClockOpen((cur) => !cur);
          }}
          style={{ cursor: 'pointer' }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="live-clock-icon">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
          <span className="live-clock-time">{time}</span>
        </button>
        {clockOpen && (
          <div
            style={{
              position: 'absolute',
              top: '110%',
              right: 0,
              zIndex: 50,
              background: '#ffffff',
              border: '1px solid #d0d7c7',
              borderRadius: '10px',
              padding: '10px',
              boxShadow: '0 8px 20px rgba(0,0,0,0.08)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              minWidth: '190px',
            }}
          >
            <label style={{ fontSize: '11px', fontWeight: 600, color: 'var(--susuno-primary-ink, #255d4f)' }}>
              {t("topbar.editSystemTimeLabel")}
            </label>
            <input
              type="time"
              step="1"
              value={clockInput}
              onChange={(e) => setClockInput(e.target.value)}
              style={{ padding: '4px 8px', border: '1px solid var(--susuno-border, #d0d7c7)', borderRadius: '6px', fontSize: '13px' }}
            />
            <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => {
                  resetSystemTime();
                  setClockOpen(false);
                }}
                style={{ padding: '4px 8px', fontSize: '11px', borderRadius: '6px', border: '1px solid var(--susuno-border, #d0d7c7)', background: 'var(--susuno-bg-elevated, #f8f9f5)', cursor: 'pointer' }}
              >
                {t("common.reset")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSystemTimeFromWib(clockInput);
                  setClockOpen(false);
                }}
                style={{ padding: '4px 10px', fontSize: '11px', fontWeight: 600, borderRadius: '6px', border: 0, background: 'var(--susuno-primary-fill, #286b5c)', color: '#ffffff', cursor: 'pointer' }}
              >
                {t("common.apply")}
              </button>
            </div>
          </div>
        )}
      </div>

      <div style={{ position: 'relative' }}>
        <button
          type="button"
          className="notification-button"
          aria-label={`${t("topbar.notifications")}: ${totalNotifs}`}
          aria-expanded={notificationsOpen}
          onClick={() => {
            setProfileOpen(false);
            setNotificationsOpen((cur) => !cur);
          }}
        >
          <Icon name="bell" />
          {totalNotifs > 0 && (
            <span className="notification-counter">{totalNotifs}</span>
          )}
        </button>

        {notificationsOpen && (
          <div className="notifications-dropdown">
            <div className="notifications-header">
              <strong>{t("topbar.notificationsTitle")}</strong>
              {totalNotifs > 0 && <span className="notifications-badge">{t("topbar.notificationsNew", { count: totalNotifs })}</span>}
            </div>

            {inspected.length > 0 && (
              <div style={{ marginBottom: 10 }}>
                <span style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#0e7490', marginBottom: 6 }}>
                  {t("topbar.readyReviewAcc", { count: inspected.length })}
                </span>
                {inspected.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="notification-item"
                    onClick={() => handleOpenShipment(s.id)}
                  >
                    <span className="notification-badge-acc">✓ {t("topbar.inspectedByDockStaff")}</span>
                    <strong>{s.id} · {s.supplier}</strong>
                    <p>
                      {t("topbar.poUnitsVerified", { po: s.po, units: s.units })}
                    </p>
                  </button>
                ))}
              </div>
            )}

            {arrived.length > 0 && (
              <div style={{ marginBottom: 10 }}>
                <span style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#b45309', marginBottom: 6 }}>
                  {t("topbar.waitingStaffDock", { count: arrived.length })}
                </span>
                {arrived.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="notification-item"
                    onClick={() => handleOpenShipment(s.id)}
                  >
                    <span className="notification-badge-arrived">{t("topbar.truckArrivedDock", { dock: s.dock })}</span>
                    <strong>{s.id} · {s.supplier}</strong>
                    <p>
                      {t("topbar.assignedWaitingScan", { staff: s.staff || '-' })}
                    </p>
                  </button>
                ))}
              </div>
            )}

            {totalNotifs === 0 && (
              <p style={{ margin: '14px 0', fontSize: 12, color: 'var(--susuno-muted, #596153)', textAlign: 'center' }}>
                {t("topbar.noNotifications")}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="dashboard-profile">
        <button
          onClick={() => {
            setNotificationsOpen(false);
            setProfileOpen((current) => !current);
          }}
          aria-expanded={profileOpen}
        >
          <span className="profile-avatar">
            {manager?.photo ? <img src={manager.photo} alt="Manager avatar" /> : name[0].toUpperCase()}
          </span>
          <span className="profile-text">
            <strong>{name.toUpperCase()}</strong>
            <small>{manager?.jobTitle || t("topbar.warehouseManager")}</small>
          </span>
          <span aria-hidden="true">⌄</span>
        </button>

        {profileOpen && (
          <div className="profile-dropdown">
            {onViewProfile && (
              <button
                onClick={() => {
                  setProfileOpen(false);
                  onViewProfile();
                }}
              >
                {t("common.viewProfile")}
              </button>
            )}
            <button onClick={onSignOut}>{t("common.signOut")}</button>
          </div>
        )}
      </div>
    </header>
  );
}

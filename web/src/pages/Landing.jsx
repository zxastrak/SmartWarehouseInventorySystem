import React, { useEffect, useState, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { useI18n } from '../i18n/I18nContext.jsx';
import '../styles/landing.css';

const API_BASE_URL =
  import.meta.env.VITE_API_URL || (import.meta.env.DEV ? '/api' : 'http://localhost:5000/api');

const COPY = {
  id: {
    skipToMain: 'Lewati ke konten utama',
    nav: {
      overview: 'Alur Terhubung',
      roles: 'Peran',
      workflow: 'Proses Inbound',
      download: 'Unduh & Coba',
      menu: 'Menu',
      closeMenu: 'Tutup',
      openWeb: 'Masuk Web',
      openDashboard: 'Buka Dashboard',
      getApp: 'Unduh APK',
      toggleDark: 'Aktifkan mode gelap',
      toggleLight: 'Aktifkan mode terang',
    },
    hero: {
      brandSubtitle: 'Smart Warehouse Inventory System',
      titleLine1Light: 'Inventaris',
      titleLine1Bold: 'Lebih Cerdas,',
      titleLine2Light: 'Operasi',
      titleLine2Bold: 'Lebih Terukur.',
      lead: 'Satukan pencatatan stok, inspeksi fisik di dok, dan persetujuan manajer dalam satu alur kerja yang tersambung antara Web Dashboard dan Mobile App.',
      ctaDownload: 'Unduh APK Android',
      ctaWeb: 'Masuk Web Console',
      ctaDashboard: 'Buka Dashboard',
      chipMobile: 'Mobile App',
      chipWeb: 'Web Dashboard',
      mascotAlt: 'Maskot staf gudang SUSUNO memegang tablet inspeksi',
    },
    mockup: {
      greeting: 'Ringkasan Gudang Hari Ini',
      stockFlow: 'Arus Stok',
      lowStock: 'Stok Menipis',
      phoneWelcome: 'Selamat Datang, Staf',
      phoneEmail: 'staf@susuno.id',
      phoneSignIn: 'Masuk',
    },
    overview: {
      headingLight1: 'Satu',
      headingBold1: 'Gudang,',
      headingLight2: 'Satu',
      headingBold2: 'Alur Terhubung.',
      lead: 'Operasi gudang menghubungkan catatan stok, pemeriksaan fisik lapangan, dan keputusan manajer. SUSUNO menjaga kejelasan status, batas tanggung jawab peran, dan kesinambungan tugas lintas perangkat.',
      problemLabel: 'Fokus Operasional',
      problemText: 'Staf lapangan dan manajer membutuhkan informasi status serta pembagian tugas yang jelas saat menerima maupun mengirim barang, sehingga hasil inspeksi dapat ditinjau sebelum transaksi diselesaikan.',
      objectivesHeading: 'Prinsip Kerja Sistem',
      objectives: [
        {
          num: '01',
          badge: 'Pandu Tugas Lapangan',
          desc: 'Membantu staf mengikuti urutan kerja di dok dan rak secara terstruktur melalui aplikasi mobile.',
        },
        {
          num: '02',
          badge: 'Dukung Review Manajer',
          desc: 'Memudahkan manajer menemukan ringkasan stok, bukti inspeksi, dan aksi persetujuan 1x ACC di web.',
        },
        {
          num: '03',
          badge: 'Status & Umpan Balik Jelas',
          desc: 'Menampilkan status proses, peringatan stok, dan konfirmasi transaksi secara konsisten dengan label dan ikon.',
        },
      ],
    },
    roles: {
      headingLight1: 'Dua',
      headingBold1: 'Peran,',
      headingLight2: 'Satu',
      headingBold2: 'Pengalaman Terpadu.',
      lead: 'Setiap peran bekerja di perangkat yang sesuai dengan kondisi kerjanya, tanpa saling menimpa wewenang.',
      items: [
        {
          num: '01',
          title: 'Staf Operasional',
          platform: 'Mobile App',
          variant: 'mobile',
          points: [
            { label: 'Tugas Lapangan', text: 'Inspeksi barang masuk di dok, picking FIFO outbound, dan presensi shift harian.' },
            { label: 'Pemindaian Barcode & QR', text: 'Scan barcode SKU unit serta QR slot rak tujuan saat proses putaway.' },
            { label: 'Bukti & Laporan', text: 'Input jumlah aktual diterima atau rusak beserta foto bukti fisik langsung dari lokasi.' },
            { label: 'Pencarian Stok', text: 'Cek posisi rak dan status ketersediaan barang sambil bergerak di area gudang.' },
          ],
        },
        {
          num: '02',
          title: 'Warehouse Manager',
          platform: 'Web Dashboard',
          variant: 'web',
          points: [
            { label: 'Pemantauan & Inventaris', text: 'Pantau kapasitas gudang, peringatan stok menipis, serta editor tata letak rak 2D dan 3D.' },
            { label: 'Review Read-Only & 1x ACC', text: 'Tinjau hasil hitungan, barcode scan, dan foto bukti staf sebelum menyetujui transaksi.' },
            { label: 'Pengadaan & Pengiriman', text: 'Kelola Purchase Order PDF, jadwal kedatangan inbound, dan pesanan outbound.' },
            { label: 'Laporan & Audit Trail', text: 'Telusuri riwayat mutasi stok, pengaturan shift staf, dan log audit setiap perubahan.' },
          ],
        },
      ],
      taglineLight1: 'PERAN BERBEDA',
      taglineBold1: 'SATU ALUR KERJA',
    },
    workflow: {
      headingLight1: 'Dari',
      headingBold1: 'Kedatangan Armada',
      headingLight2: 'Hingga',
      headingBold2: 'Penerimaan Disetujui',
      lead: 'Enam tahap serah terima inbound yang menjaga akurasi fisik antara staf dok dan manajer gudang.',
      steps: [
        { num: '01', text: 'Setujui Purchase Order dan jadwalkan kedatangan pengiriman di Web Console.' },
        { num: '02', text: 'Manajer menandai armada tiba di dok dan mengatur penugasan staf.' },
        { num: '03', text: 'Staf memeriksa fisik barang, memindai barcode unit, dan mengirim temuan via Mobile App.' },
        { num: '04', text: 'Manajer meninjau hasil hitungan aktual serta bukti foto secara read-only di web.' },
        { num: '05', text: 'Selesaikan penerimaan dengan persetujuan 1x ACC sesuai aturan transaksi.' },
        { num: '06', text: 'Lanjutkan penataan barang ke slot rak tujuan (Putaway) hingga saldo stok terbarui.' },
      ],
      exceptionLabel: 'Penanganan Kendala',
      exceptionText: 'Barang rusak atau selisih kuantitas wajib disertai laporan kendala dan bukti foto untuk ditinjau sebelum persetujuan lanjutan.',
    },
    hub: {
      headingLight: 'Mulai Gunakan',
      headingBold: 'SUSUNO',
      lead: 'Pasang aplikasi Android untuk staf lapangan atau buka Web Console langsung dari browser manajer.',
      apkTitle: 'SUSUNO Mobile (Android)',
      apkDesc: 'Berkas APK resmi untuk ponsel atau perangkat scanner Android staf gudang.',
      apkLoading: 'Memeriksa rilis terbaru...',
      apkVersionLabel: 'Versi',
      apkStatusLabel: 'Status',
      apkAvailable: 'Siap diunduh',
      apkUnavailable: 'APK belum tersedia',
      apkUnavailableHint: 'Berkas susuno-mobile.apk belum di-build di server.',
      apkErrorHint: 'Backend tidak terjangkau (/api/app/latest).',
      apkRetry: 'Muat ulang',
      apkDownloadBtn: 'Unduh susuno-mobile.apk',
      webTitle: 'SUSUNO Web Console',
      webDesc: 'Akses langsung dari browser desktop tanpa instalasi untuk mengelola seluruh gudang.',
      webSignIn: 'Masuk Web Console',
      webSignUp: 'Daftar Workspace',
      webDashboard: 'Buka Dashboard',
    },
    footer: {
      copy: '© 2026 SUSUNO · Smart Warehouse Inventory System',
    },
  },
  en: {
    skipToMain: 'Skip to main content',
    nav: {
      overview: 'Overview',
      roles: 'Roles',
      workflow: 'Receiving Flow',
      download: 'Download & Try',
      menu: 'Menu',
      closeMenu: 'Close',
      openWeb: 'Sign In Web',
      openDashboard: 'Open Dashboard',
      getApp: 'Download APK',
      toggleDark: 'Enable dark mode',
      toggleLight: 'Enable light mode',
    },
    hero: {
      brandSubtitle: 'Smart Warehouse Inventory System',
      titleLine1Light: 'Smarter',
      titleLine1Bold: 'Inventory,',
      titleLine2Light: 'Better',
      titleLine2Bold: 'Operations.',
      lead: 'Connect inventory records, physical dock inspections, and managerial approval in one shared workflow across Web Dashboard and Mobile App.',
      ctaDownload: 'Download Android APK',
      ctaWeb: 'Sign In Web Console',
      ctaDashboard: 'Open Dashboard',
      chipMobile: 'Mobile App',
      chipWeb: 'Web Dashboard',
      mascotAlt: 'SUSUNO warehouse staff mascot holding an inspection tablet',
    },
    mockup: {
      greeting: 'Warehouse Overview',
      stockFlow: 'Stock Flow',
      lowStock: 'Low Stock Items',
      phoneWelcome: 'Welcome, Staff',
      phoneEmail: 'staff@susuno.id',
      phoneSignIn: 'Sign In',
    },
    overview: {
      headingLight1: 'One',
      headingBold1: 'Warehouse,',
      headingLight2: 'One',
      headingBold2: 'Connected Workflow.',
      lead: 'Warehouse operations connect inventory records, physical inspections, and managerial decisions. SUSUNO focuses on clear status information, role responsibilities, and task continuity across devices.',
      problemLabel: 'Operational Focus',
      problemText: 'Warehouse staff and managers need clear status information and responsibilities when receiving and dispatching goods, so inspection results can be reviewed before transactions are completed.',
      objectivesHeading: 'Design Objectives',
      objectives: [
        {
          num: '01',
          badge: 'Guide Field Tasks',
          desc: 'Help floor staff follow receiving, picking, and putaway steps clearly on mobile.',
        },
        {
          num: '02',
          badge: 'Support Managerial Reviews',
          desc: 'Help managers locate summaries, inspection evidence, and single-click ACC actions on web.',
        },
        {
          num: '03',
          badge: 'Clarify System Feedback',
          desc: 'Present status labels, stock alerts, and confirmations consistently with text and icons.',
        },
      ],
    },
    roles: {
      headingLight1: 'Two',
      headingBold1: 'Roles,',
      headingLight2: 'A',
      headingBold2: 'Connected Experience.',
      lead: 'Each role works on the device suited to its environment, with clear operational boundaries.',
      items: [
        {
          num: '01',
          title: 'Operational Staff',
          platform: 'Mobile App',
          variant: 'mobile',
          points: [
            { label: 'Field Tasks', text: 'Run inbound dock inspections, FIFO outbound picking, and daily shift check-in.' },
            { label: 'Barcode & QR Scanning', text: 'Scan unit SKU barcodes and destination rack QR codes during putaway.' },
            { label: 'Evidence & Submission', text: 'Record accepted or damaged quantities with photo proof straight from the dock.' },
            { label: 'Stock Search', text: 'Check rack locations and stock availability while moving across warehouse zones.' },
          ],
        },
        {
          num: '02',
          title: 'Warehouse Manager',
          platform: 'Web Dashboard',
          variant: 'web',
          points: [
            { label: 'Monitoring & Inventory', text: 'Track warehouse capacity, low-stock alerts, and the 2D/3D warehouse layout editor.' },
            { label: 'Read-Only Review & ACC', text: 'Review staff counts, scanned barcodes, and damage photos before final approval.' },
            { label: 'Procurement & Shipments', text: 'Manage PDF Purchase Orders, inbound arrival schedules, and outbound fulfillment.' },
            { label: 'Reports & Audit Trail', text: 'Inspect stock movement history, shift schedules, and traceable audit records.' },
          ],
        },
      ],
      taglineLight1: 'DIFFERENT ROLES',
      taglineBold1: 'ONE WORKFLOW',
    },
    workflow: {
      headingLight1: 'From',
      headingBold1: 'Arrival',
      headingLight2: 'To',
      headingBold2: 'Approved Receiving',
      lead: 'Six structured inbound handover steps connecting dock inspection on mobile with managerial approval on web.',
      steps: [
        { num: '01', text: 'Approve purchase order and schedule delivery in the Web Console.' },
        { num: '02', text: 'Manager marks shipment arrival at the dock and arranges staff assignments.' },
        { num: '03', text: 'Staff inspect physical goods, scan unit barcodes, and submit findings on mobile.' },
        { num: '04', text: 'Manager reviews actual counts and photo evidence in read-only mode on the website.' },
        { num: '05', text: 'Complete receiving with single-click ACC under application rules.' },
        { num: '06', text: 'Continue to rack putaway so slot balances and master inventory stay in sync.' },
      ],
      exceptionLabel: 'Exception Handling',
      exceptionText: 'Damaged goods or quantity differences require an issue report and photo evidence review before the next authorised action.',
    },
    hub: {
      headingLight: 'Start Using',
      headingBold: 'SUSUNO',
      lead: 'Install the Android app for field staff or launch the Web Console directly in your desktop browser.',
      apkTitle: 'SUSUNO Mobile (Android)',
      apkDesc: 'Official APK package for floor staff Android phones and handheld scanners.',
      apkLoading: 'Checking latest release...',
      apkVersionLabel: 'Version',
      apkStatusLabel: 'Status',
      apkAvailable: 'Ready to download',
      apkUnavailable: 'APK not built yet',
      apkUnavailableHint: 'susuno-mobile.apk has not been built on the server yet.',
      apkErrorHint: 'Backend is unreachable (/api/app/latest).',
      apkRetry: 'Reload',
      apkDownloadBtn: 'Download susuno-mobile.apk',
      webTitle: 'SUSUNO Web Console',
      webDesc: 'Open directly in your browser with no installation required to manage warehouse operations.',
      webSignIn: 'Sign In Web Console',
      webSignUp: 'Create Workspace',
      webDashboard: 'Open Dashboard',
    },
    footer: {
      copy: '© 2026 SUSUNO · Smart Warehouse Inventory System',
    },
  },
};

function getInitialTheme() {
  try {
    const saved = localStorage.getItem('susuno_landing_theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {}
  return 'light';
}

const DEFAULT_APK_META = {
  version: '1.0.0',
  versionCode: 1,
  releaseDate: '2026-10-28',
  downloadUrl: '/downloads/susuno-mobile.apk',
  apkAvailable: true,
};

function SusunoAsterisk({ className = '', size = 48 }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="currentColor"
      aria-hidden="true"
    >
      <rect x="41" y="6" width="18" height="88" rx="2" />
      <rect x="41" y="6" width="18" height="88" rx="2" transform="rotate(45 50 50)" />
      <rect x="41" y="6" width="18" height="88" rx="2" transform="rotate(90 50 50)" />
      <rect x="41" y="6" width="18" height="88" rx="2" transform="rotate(135 50 50)" />
    </svg>
  );
}

export default function Landing({ isLoggedIn = false, onOpenSignIn, onOpenSignUp, onOpenDashboard }) {
  const { lang, setLang } = useI18n();
  const copy = COPY[lang === 'en' ? 'en' : 'id'];

  const [theme, setTheme] = useState(getInitialTheme);
  const [menuOpen, setMenuOpen] = useState(false);
  const [apkState, setApkState] = useState({ status: 'ready', data: DEFAULT_APK_META });

  const fetchApkMeta = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/app/latest`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success && json?.data && json.data.apkAvailable) {
        setApkState({
          status: 'ready',
          data: {
            ...json.data,
            downloadUrl: `${API_BASE_URL.replace(/\/api$/, '')}${json.data.downloadUrl || '/api/app/download'}`,
          },
        });
      }
    } catch {
      // Backend offline: keep static fallback (/downloads/susuno-mobile.apk) ready
    }
  }, []);

  useEffect(() => {
    fetchApkMeta();
  }, [fetchApkMeta]);

  useEffect(() => {
    try {
      localStorage.setItem('susuno_landing_theme', theme);
    } catch {}
  }, [theme]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const handleToggleTheme = useCallback(() => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    const reduceMotion =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const canTransition =
      !reduceMotion &&
      typeof document !== 'undefined' &&
      typeof document.startViewTransition === 'function';

    if (canTransition) {
      const wrap = document.createElement('div');
      wrap.className = 'susuno-theme-sweep-wrap';
      ['l1', 'l2', 'l3'].forEach((cls) => {
        const band = document.createElement('div');
        band.className = `susuno-theme-sweep-band ${cls}`;
        wrap.appendChild(band);
      });
      document.body.appendChild(wrap);
      try {
        const transition = document.startViewTransition(() => {
          flushSync(() => {
            setTheme(nextTheme);
          });
        });
        transition.finished.finally(() => {
          wrap.remove();
        });
        return;
      } catch {
        wrap.remove();
      }
    }

    setTheme(nextTheme);
  }, [theme]);

  const downloadHref = apkState.data?.downloadUrl || DEFAULT_APK_META.downloadUrl;

  return (
    <div className="slp-root" data-landing-theme={theme}>
      <a className="slp-skip-link" href="#main-content">
        {copy.skipToMain}
      </a>

      <header className="slp-header">
        <div className="slp-container">
          <div className="slp-nav-row">
            <a className="slp-brand" href="#main-content">
              <img
                className="slp-brand-logo"
                src="/assets/susuno-logo.png"
                alt="SUSUNO"
                width="34"
                height="34"
                fetchPriority="high"
              />
              <span className="slp-brand-name">SUSUNO</span>
            </a>

            <nav className="slp-nav-links" aria-label="Navigasi utama">
              <a href="#ringkasan">{copy.nav.overview}</a>
              <a href="#platform">{copy.nav.roles}</a>
              <a href="#alur">{copy.nav.workflow}</a>
              <a href="#unduh">{copy.nav.download}</a>
            </nav>

            <div className="slp-nav-actions">
              <div className="slp-lang-toggle" role="group" aria-label="Language">
                <button
                  type="button"
                  className={`slp-lang-btn ${lang !== 'en' ? 'is-active' : ''}`}
                  aria-pressed={lang !== 'en'}
                  onClick={() => setLang('id')}
                >
                  ID
                </button>
                <button
                  type="button"
                  className={`slp-lang-btn ${lang === 'en' ? 'is-active' : ''}`}
                  aria-pressed={lang === 'en'}
                  onClick={() => setLang('en')}
                >
                  EN
                </button>
              </div>

              <button
                type="button"
                className="slp-icon-btn"
                onClick={handleToggleTheme}
                aria-label={theme === 'dark' ? copy.nav.toggleLight : copy.nav.toggleDark}
                title={theme === 'dark' ? copy.nav.toggleLight : copy.nav.toggleDark}
              >
                {theme === 'dark' ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="4" />
                    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                  </svg>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                  </svg>
                )}
              </button>

              <div className="slp-nav-cta-desktop">
                <button
                  type="button"
                  className="slp-btn-secondary slp-btn-compact"
                  onClick={isLoggedIn ? onOpenDashboard : onOpenSignIn}
                >
                  {isLoggedIn ? copy.nav.openDashboard : copy.nav.openWeb}
                </button>
                <a className="slp-btn-primary slp-btn-compact" href="#unduh">
                  {copy.nav.getApp}
                </a>
              </div>

              <button
                type="button"
                className="slp-menu-btn"
                aria-expanded={menuOpen}
                aria-controls="slp-mobile-menu"
                onClick={() => setMenuOpen((prev) => !prev)}
              >
                {menuOpen ? copy.nav.closeMenu : copy.nav.menu}
              </button>
            </div>
          </div>
        </div>

        {menuOpen && (
          <div id="slp-mobile-menu" className="slp-mobile-drawer">
            <nav className="slp-mobile-links" aria-label="Menu mobile">
              <a href="#ringkasan" onClick={() => setMenuOpen(false)}>
                {copy.nav.overview}
              </a>
              <a href="#platform" onClick={() => setMenuOpen(false)}>
                {copy.nav.roles}
              </a>
              <a href="#alur" onClick={() => setMenuOpen(false)}>
                {copy.nav.workflow}
              </a>
              <a href="#unduh" onClick={() => setMenuOpen(false)}>
                {copy.nav.download}
              </a>
            </nav>
            <div className="slp-mobile-ctas">
              <button
                type="button"
                className="slp-btn-secondary"
                onClick={() => {
                  setMenuOpen(false);
                  if (isLoggedIn) onOpenDashboard();
                  else onOpenSignIn();
                }}
              >
                {isLoggedIn ? copy.nav.openDashboard : copy.nav.openWeb}
              </button>
              <a className="slp-btn-primary" href="#unduh" onClick={() => setMenuOpen(false)}>
                {copy.nav.getApp}
              </a>
            </div>
          </div>
        )}
      </header>

      <main id="main-content">
        {/* 1. Hero Editorial Mint-Forest (Slide 1 identity) */}
        <section className="slp-hero">
          <SusunoAsterisk className="slp-hero-asterisk" size={260} />

          <div className="slp-container">
            <div className="slp-hero-grid">
              <div className="slp-hero-copy">
                <div className="slp-hero-lockup">
                  <img
                    className="slp-hero-lockup-logo"
                    src="/assets/susuno-logo.png"
                    alt=""
                    width="48"
                    height="48"
                    fetchPriority="high"
                  />
                  <div className="slp-hero-lockup-text">
                    <span className="slp-hero-lockup-name">SUSUNO</span>
                    <span className="slp-hero-lockup-sub">{copy.hero.brandSubtitle}</span>
                  </div>
                </div>

                <h1 className="slp-hero-title">
                  <span className="slp-weight-light">{copy.hero.titleLine1Light}</span>{' '}
                  <strong className="slp-weight-bold">{copy.hero.titleLine1Bold}</strong>
                  <br />
                  <span className="slp-weight-light">{copy.hero.titleLine2Light}</span>{' '}
                  <strong className="slp-weight-bold">{copy.hero.titleLine2Bold}</strong>
                </h1>

                <p className="slp-hero-lead">{copy.hero.lead}</p>

                <div className="slp-hero-actions">
                  <a className="slp-btn-hero-primary" href="#unduh">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    <span>{copy.hero.ctaDownload}</span>
                  </a>
                  <button
                    type="button"
                    className="slp-btn-hero-secondary"
                    onClick={isLoggedIn ? onOpenDashboard : onOpenSignIn}
                  >
                    {isLoggedIn ? copy.hero.ctaDashboard : copy.hero.ctaWeb}
                  </button>
                </div>

                <div className="slp-hero-chips">
                  <span className="slp-hero-chip">
                    <span>{copy.hero.chipMobile}</span>
                    <span className="slp-hero-chip-dot" aria-hidden="true" />
                  </span>
                  <span className="slp-hero-chip">
                    <span>{copy.hero.chipWeb}</span>
                    <span className="slp-hero-chip-dot" aria-hidden="true" />
                  </span>
                </div>
              </div>

              {/* Visual Showcase: Laptop Dashboard + Smartphone App + 3D Mascot */}
              <div className="slp-stage" aria-label="Pratinjau visual SUSUNO Web dan Mobile">
                {/* Laptop Mockup */}
                <div className="slp-laptop">
                  <div className="slp-laptop-lid">
                    <div className="slp-laptop-camera" aria-hidden="true" />
                    <div className="slp-laptop-screen">
                      <div className="slp-mock-sidebar" aria-hidden="true">
                        <div className="slp-mock-brand">
                          <img src="/assets/susuno-logo.png" alt="" width="14" height="14" />
                          <span>SUSUNO</span>
                        </div>
                        <div className="slp-mock-nav">
                          <span className="is-active">Dashboard</span>
                          <span>Inventory</span>
                          <span>Inbound</span>
                          <span>Outbound</span>
                          <span>Layout 3D</span>
                          <span>Audit Trail</span>
                        </div>
                      </div>

                      <div className="slp-mock-main" aria-hidden="true">
                        <div className="slp-mock-head">
                          <strong>{copy.mockup.greeting}</strong>
                          <span className="slp-mock-pill">WH-01</span>
                        </div>

                        <div className="slp-mock-kpis">
                          <div className="slp-mock-kpi kpi-green">
                            <span>Total</span>
                            <strong>1,000</strong>
                          </div>
                          <div className="slp-mock-kpi kpi-mint">
                            <span>In Stock</span>
                            <strong>500</strong>
                          </div>
                          <div className="slp-mock-kpi kpi-amber">
                            <span>Low Stock</span>
                            <strong>365</strong>
                          </div>
                          <div className="slp-mock-kpi kpi-rose">
                            <span>Out</span>
                            <strong>47</strong>
                          </div>
                        </div>

                        <div className="slp-mock-chart-card">
                          <div className="slp-mock-chart-head">
                            <span>{copy.mockup.stockFlow}</span>
                            <span className="slp-mock-legend">
                              <i className="dot-in" /> In
                              <i className="dot-out" /> Out
                            </span>
                          </div>
                          <svg className="slp-mock-svg" viewBox="0 0 240 66" fill="none">
                            <line x1="0" y1="16" x2="240" y2="16" stroke="#e2e8f0" strokeWidth="1" />
                            <line x1="0" y1="38" x2="240" y2="38" stroke="#e2e8f0" strokeWidth="1" />
                            <line x1="0" y1="58" x2="240" y2="58" stroke="#e2e8f0" strokeWidth="1" />
                            <path
                              d="M4 50 C34 46, 56 30, 88 34 C118 38, 138 14, 174 20 C202 25, 218 12, 236 10"
                              stroke="#286b5c"
                              strokeWidth="2.4"
                              strokeLinecap="round"
                            />
                            <path
                              d="M4 56 C38 52, 68 42, 102 44 C134 46, 154 24, 184 36 C206 44, 222 48, 236 52"
                              stroke="#dc2626"
                              strokeWidth="2"
                              strokeLinecap="round"
                            />
                            <circle cx="174" cy="20" r="3.5" fill="#286b5c" />
                            <circle cx="154" cy="28" r="3" fill="#dc2626" />
                          </svg>
                        </div>

                        <div className="slp-mock-table">
                          <div className="slp-mock-table-head">
                            <span>{copy.mockup.lowStock}</span>
                            <span>Status</span>
                          </div>
                          <div className="slp-mock-row">
                            <span>║▌║ SKU-4021</span>
                            <span className="slp-mock-tag warn">Low</span>
                          </div>
                          <div className="slp-mock-row">
                            <span>║▌║ SKU-1180</span>
                            <span className="slp-mock-tag ok">Normal</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="slp-laptop-base" aria-hidden="true">
                    <div className="slp-laptop-notch" />
                  </div>
                </div>

                {/* Smartphone Mockup */}
                <div className="slp-phone" aria-hidden="true">
                  <div className="slp-phone-island" />
                  <div className="slp-phone-screen">
                    <div className="slp-phone-brand">
                      <img src="/assets/susuno-logo.png" alt="" width="14" height="14" />
                      <span>SUSUNO</span>
                    </div>
                    <img
                      className="slp-phone-avatar"
                      src="/assets/warehouse-staff.png"
                      alt=""
                      width="52"
                      height="52"
                    />
                    <strong className="slp-phone-title">{copy.mockup.phoneWelcome}</strong>
                    <div className="slp-phone-field">{copy.mockup.phoneEmail}</div>
                    <div className="slp-phone-field">••••••••</div>
                    <div className="slp-phone-btn">{copy.mockup.phoneSignIn}</div>
                  </div>
                </div>

                {/* 3D Warehouse Staff Mascot */}
                <img
                  className="slp-mascot"
                  src="/assets/warehouse-staff.png"
                  alt={copy.hero.mascotAlt}
                  width="240"
                  height="240"
                  fetchPriority="high"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 2. Connected Workflow & 3 Design Objectives (Slide 2) */}
        <section id="ringkasan" className="slp-section slp-section-overview">
          <div className="slp-container">
            <div className="slp-editorial-head">
              <h2 className="slp-display-heading">
                <span className="slp-weight-light">{copy.overview.headingLight1}</span>{' '}
                <strong className="slp-weight-bold">{copy.overview.headingBold1}</strong>
                <br />
                <span className="slp-weight-light">{copy.overview.headingLight2}</span>{' '}
                <strong className="slp-weight-bold">{copy.overview.headingBold2}</strong>
              </h2>
              <p className="slp-section-lead">{copy.overview.lead}</p>
            </div>

            {/* Problem Statement Band */}
            <div className="slp-statement-band">
              <div className="slp-statement-content">
                <span className="slp-statement-label">{copy.overview.problemLabel}</span>
                <p className="slp-statement-text">{copy.overview.problemText}</p>
              </div>
              <SusunoAsterisk className="slp-statement-asterisk" size={76} />
            </div>

            {/* Numbered Objectives 01 | 02 | 03 */}
            <div className="slp-objectives-wrap">
              <div className="slp-rule-heading">
                <h3>{copy.overview.objectivesHeading}</h3>
                <span className="slp-rule-line" aria-hidden="true" />
              </div>

              <ol className="slp-objectives-list">
                {copy.overview.objectives.map((obj) => (
                  <li key={obj.num} className="slp-objective-item">
                    <span className="slp-objective-num" aria-hidden="true">{obj.num}</span>
                    <div className="slp-objective-body">
                      <span className="slp-objective-pill">{obj.badge}</span>
                      <p>{obj.desc}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* 3. Two Roles, One Connected Experience (Slide 3) */}
        <section id="platform" className="slp-section slp-section-roles">
          <div className="slp-container">
            <div className="slp-editorial-head">
              <h2 className="slp-display-heading">
                <span className="slp-weight-light">{copy.roles.headingLight1}</span>{' '}
                <strong className="slp-weight-bold">{copy.roles.headingBold1}</strong>{' '}
                <span className="slp-weight-light">{copy.roles.headingLight2}</span>{' '}
                <strong className="slp-weight-bold">{copy.roles.headingBold2}</strong>
              </h2>
              <p className="slp-section-lead">{copy.roles.lead}</p>
            </div>

            <div className="slp-role-stack">
              {copy.roles.items.map((role) => (
                <article key={role.num} className={`slp-role-panel slp-role-panel-${role.variant}`}>
                  <div className="slp-role-identity">
                    <div className="slp-role-num-row">
                      <span className="slp-role-num">{role.num}</span>
                      <SusunoAsterisk className="slp-role-asterisk" size={34} />
                    </div>
                    <h3 className="slp-role-title">{role.title}</h3>
                    <span className={`slp-role-badge slp-role-badge-${role.variant}`}>
                      {role.platform}
                    </span>
                  </div>

                  <ul className="slp-role-points">
                    {role.points.map((pt) => (
                      <li key={pt.label}>
                        <strong>{pt.label}:</strong> {pt.text}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>

            <p className="slp-roles-tagline" aria-hidden="true">
              <span>{copy.roles.taglineLight1}</span>
              <strong>{copy.roles.taglineBold1}</strong>
            </p>
          </div>
        </section>

        {/* 4. From Arrival to Approved Receiving: 6-step Workflow (Slide 4) */}
        <section id="alur" className="slp-section slp-section-workflow">
          <div className="slp-container">
            <div className="slp-editorial-head">
              <h2 className="slp-display-heading">
                <span className="slp-weight-light">{copy.workflow.headingLight1}</span>{' '}
                <strong className="slp-weight-bold">{copy.workflow.headingBold1}</strong>
                <br />
                <span className="slp-weight-light">{copy.workflow.headingLight2}</span>{' '}
                <strong className="slp-weight-bold">{copy.workflow.headingBold2}</strong>
              </h2>
              <p className="slp-section-lead">{copy.workflow.lead}</p>
            </div>

            <ol className="slp-step-list">
              {copy.workflow.steps.map((step) => (
                <li key={step.num} className="slp-step-row">
                  <span className="slp-step-num">{step.num}</span>
                  <div className="slp-step-bar">
                    <span>{step.text}</span>
                  </div>
                </li>
              ))}
            </ol>

            <div className="slp-exception-note">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <p>
                <strong>{copy.workflow.exceptionLabel}:</strong> {copy.workflow.exceptionText}
              </p>
            </div>
          </div>
        </section>

        {/* 5. Download APK & Try Web Hub */}
        <section id="unduh" className="slp-section slp-section-hub">
          <div className="slp-container">
            <div className="slp-editorial-head">
              <h2 className="slp-display-heading">
                <span className="slp-weight-light">{copy.hub.headingLight}</span>{' '}
                <strong className="slp-weight-bold">{copy.hub.headingBold}</strong>
              </h2>
              <p className="slp-section-lead">{copy.hub.lead}</p>
            </div>

            <div className="slp-hub-grid">
              <article className="slp-hub-card">
                <div>
                  <h3>{copy.hub.apkTitle}</h3>
                  <p>{copy.hub.apkDesc}</p>
                </div>

                {apkState.status === 'loading' && (
                  <div className="slp-apk-meta" aria-live="polite">
                    <div className="slp-apk-meta-row">
                      <span>{copy.hub.apkLoading}</span>
                    </div>
                  </div>
                )}

                {(apkState.status === 'ready' || apkState.status === 'unavailable') && apkState.data && (
                  <div className="slp-apk-meta">
                    <div className="slp-apk-meta-row">
                      <span>{copy.hub.apkVersionLabel}</span>
                      <strong>v{apkState.data.version}</strong>
                    </div>
                    <div className="slp-apk-meta-row">
                      <span>{copy.hub.apkStatusLabel}</span>
                      <span
                        className={`slp-status-pill ${
                          apkState.status === 'ready' ? 'slp-status-success' : 'slp-status-warn'
                        }`}
                      >
                        {apkState.status === 'ready' ? copy.hub.apkAvailable : copy.hub.apkUnavailable}
                      </span>
                    </div>
                  </div>
                )}

                {apkState.status === 'unavailable' && (
                  <div className="slp-apk-alert slp-apk-alert-warn" role="status">
                    {copy.hub.apkUnavailableHint}
                  </div>
                )}

                {apkState.status === 'error' && (
                  <div className="slp-apk-alert slp-apk-alert-error" role="alert">
                    {copy.hub.apkErrorHint}
                  </div>
                )}

                <div className="slp-hub-actions">
                  {apkState.status === 'ready' ? (
                    <a className="slp-btn-primary" href={downloadHref} download="susuno-mobile.apk">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                      </svg>
                      <span>{copy.hub.apkDownloadBtn}</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="slp-btn-secondary"
                      onClick={fetchApkMeta}
                      disabled={apkState.status === 'loading'}
                    >
                      {copy.hub.apkRetry}
                    </button>
                  )}
                </div>
              </article>

              <article className="slp-hub-card slp-hub-card-web">
                <div>
                  <h3>{copy.hub.webTitle}</h3>
                  <p>{copy.hub.webDesc}</p>
                </div>

                <div className="slp-hub-actions">
                  {isLoggedIn ? (
                    <button type="button" className="slp-btn-primary" onClick={onOpenDashboard}>
                      {copy.hub.webDashboard}
                    </button>
                  ) : (
                    <>
                      <button type="button" className="slp-btn-primary" onClick={onOpenSignIn}>
                        {copy.hub.webSignIn}
                      </button>
                      <button type="button" className="slp-btn-secondary" onClick={onOpenSignUp}>
                        {copy.hub.webSignUp}
                      </button>
                    </>
                  )}
                </div>
              </article>
            </div>
          </div>
        </section>
      </main>

      <footer className="slp-footer">
        <div className="slp-container">
          <div className="slp-footer-row">
            <p className="slp-footer-copy">{copy.footer.copy}</p>
            <nav className="slp-footer-links" aria-label="Tautan footer">
              <a href="#ringkasan">{copy.nav.overview}</a>
              <a href="#platform">{copy.nav.roles}</a>
              <a href="#alur">{copy.nav.workflow}</a>
              <a href="#unduh">{copy.nav.download}</a>
              <a
                href="/signin"
                onClick={(e) => {
                  e.preventDefault();
                  if (isLoggedIn) onOpenDashboard();
                  else onOpenSignIn();
                }}
              >
                {isLoggedIn ? copy.nav.openDashboard : copy.nav.openWeb}
              </a>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}

import React, { useState, useEffect, useRef, useMemo } from 'react';
import DashboardSidebar from '../components/DashboardSidebar.jsx';
import WarehouseHeader from '../components/WarehouseHeader.jsx';
import DashboardIcon from '../components/DashboardIcon.jsx';
import '../styles/dashboard.css';
import '../styles/inventory.css';
import '../styles/inbound.css';
import '../styles/suppliers.css';

const BUYER_TYPES = ['Retail', 'Wholesale', 'Corporate', 'Distributor'];
const BUYER_STATUSES = ['Active', 'Inactive'];

const EMPTY_FORM = {
  name: '',
  buyer_type: 'Retail',
  status: 'Active',
  contact_person: '',
  email: '',
  phone: '',
  address: '',
  notes: '',
};

function getInitials(name = '') {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || 'BY'
  );
}

export default function Buyers({
  initialBuyer = null,
  manager,
  warehouse,
  buyers = [],
  outboundShipments = [],
  onCreateBuyer,
  onUpdateBuyer,
  onDeleteBuyer,
  onNavigate,
  onSignOut,
}) {
  const [navOpen, setNavOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('All Types');
  const [statusFilter, setStatusFilter] = useState('All Statuses');
  const [sort, setSort] = useState('name-asc');
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formModal, setFormModal] = useState(null); // { mode: 'create' } | { mode: 'edit', buyer }
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [detailsBuyer, setDetailsBuyer] = useState(null);

  const formDialogRef = useRef(null);
  const deleteDialogRef = useRef(null);
  const detailsDialogRef = useRef(null);

  const warehouseName = warehouse?.warehouseName || 'Main Warehouse';

  useEffect(() => {
    if (initialBuyer && buyers.length > 0) {
      const found = buyers.find(
        (b) =>
          String(b.id) === String(initialBuyer) ||
          (b.name && b.name.toLowerCase() === String(initialBuyer).toLowerCase())
      );
      if (found) setDetailsBuyer(found);
    }
  }, [initialBuyer, buyers]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const currentUrl = new URL(window.location.href);
      if (detailsBuyer) {
        currentUrl.searchParams.set('buyer', detailsBuyer.name || detailsBuyer.id);
      } else {
        currentUrl.searchParams.delete('buyer');
      }
      if (currentUrl.pathname === '/buyers') {
        window.history.replaceState(null, '', currentUrl.pathname + currentUrl.search);
      }
    }
  }, [detailsBuyer]);

  useEffect(() => {
    if (formModal) formDialogRef.current?.showModal();
    else formDialogRef.current?.close();
  }, [formModal]);

  useEffect(() => {
    if (deleteTarget) deleteDialogRef.current?.showModal();
    else deleteDialogRef.current?.close();
  }, [deleteTarget]);

  useEffect(() => {
    if (detailsBuyer) detailsDialogRef.current?.showModal();
    else detailsDialogRef.current?.close();
  }, [detailsBuyer]);

  const buyerStats = useMemo(() => {
    const map = {};
    buyers.forEach((b) => {
      const normalized = (b.name || '').toLowerCase().trim();
      const shipments = outboundShipments.filter(
        (out) => (out.destination || '').toLowerCase().trim() === normalized
      );
      const activeShipments = shipments.filter((out) => out.status !== 'Shipped');
      const totalUnits = shipments.reduce((sum, out) => sum + (Number(out.units) || 0), 0);
      map[b.id] = { shipments, activeShipments, totalUnits };
    });
    return map;
  }, [buyers, outboundShipments]);

  const totalBuyers = buyers.length;
  const activeBuyers = buyers.filter((b) => (b.status || 'Active') === 'Active').length;
  const totalLinkedOrders = buyers.reduce(
    (sum, b) => sum + (buyerStats[b.id]?.shipments.length || 0),
    0
  );
  const activeDeliveries = buyers.reduce(
    (sum, b) => sum + (buyerStats[b.id]?.activeShipments.length || 0),
    0
  );

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    return buyers
      .filter((b) => {
        if (typeFilter !== 'All Types' && (b.buyer_type || 'Retail') !== typeFilter) return false;
        if (statusFilter !== 'All Statuses' && (b.status || 'Active') !== statusFilter) return false;
        if (!q) return true;
        return [b.name, b.contact_person, b.email, b.phone, b.address, b.buyer_type]
          .filter(Boolean)
          .some((field) => field.toLowerCase().includes(q));
      })
      .sort((a, b) => {
        if (sort === 'name-asc') return (a.name || '').localeCompare(b.name || '');
        if (sort === 'name-desc') return (b.name || '').localeCompare(a.name || '');
        if (sort === 'orders-desc') {
          return (buyerStats[b.id]?.shipments.length || 0) - (buyerStats[a.id]?.shipments.length || 0);
        }
        return (Number(b.id) || 0) - (Number(a.id) || 0);
      });
  }, [buyers, query, typeFilter, statusFilter, sort, buyerStats]);

  const itemsPerPage = 8;
  const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage));
  const activePage = Math.min(page, totalPages);
  const visible = filtered.slice((activePage - 1) * itemsPerPage, activePage * itemsPerPage);

  useEffect(() => {
    setPage(1);
  }, [query, typeFilter, statusFilter, sort]);

  function navigate(label) {
    if (label === 'Warehouse Layout') {
      onNavigate?.('warehouse-layout');
      return;
    }
    const routes = {
      Dashboard: 'dashboard',
      Inventory: 'inventory',
      Inbound: 'inbound',
      Outbound: 'outbound',
      'AI Insight': 'ai-insight',
      'Purchase Orders': 'purchase-orders',
      Suppliers: 'suppliers',
      Buyers: 'buyers',
      Reports: 'reports',
      'Audit Trail': 'audit-trail',
      'Staff Management': 'staff-management',
      Settings: 'settings',
    };
    if (label === 'Buyers') {
      setQuery('');
      setTypeFilter('All Types');
      setStatusFilter('All Statuses');
      setNotice('');
    } else if (routes[label]) {
      onNavigate?.(routes[label]);
    }
  }

  function openCreateModal() {
    setFormData(EMPTY_FORM);
    setError('');
    setFormModal({ mode: 'create' });
  }

  function openEditModal(buyer) {
    setFormData({
      name: buyer.name || '',
      buyer_type: buyer.buyer_type || 'Retail',
      status: buyer.status || 'Active',
      contact_person: buyer.contact_person || '',
      email: buyer.email || '',
      phone: buyer.phone || '',
      address: buyer.address || '',
      notes: buyer.notes || '',
    });
    setError('');
    setFormModal({ mode: 'edit', buyer });
  }

  async function handleSaveBuyer(e) {
    e.preventDefault();
    const trimmedName = formData.name.trim();
    const trimmedEmail = formData.email.trim();

    if (!trimmedName) {
      setError('Nama buyer wajib diisi.');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Format email buyer tidak valid.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    const payload = {
      name: trimmedName,
      buyer_type: formData.buyer_type,
      status: formData.status,
      contact_person: formData.contact_person.trim() || null,
      email: trimmedEmail || null,
      phone: formData.phone.trim() || null,
      address: formData.address.trim() || null,
      notes: formData.notes.trim() || null,
    };

    try {
      if (formModal?.mode === 'create') {
        const res = await onCreateBuyer?.(payload);
        if (res?.error) {
          setError(res.error);
          setIsSubmitting(false);
          return;
        }
        setNotice(`Buyer "${payload.name}" berhasil ditambahkan.`);
      } else if (formModal?.mode === 'edit' && formModal.buyer) {
        const res = await onUpdateBuyer?.(formModal.buyer.id, payload);
        if (res?.error) {
          setError(res.error);
          setIsSubmitting(false);
          return;
        }
        if (detailsBuyer?.id === formModal.buyer.id) {
          setDetailsBuyer({ ...formModal.buyer, ...payload });
        }
        setNotice(`Data buyer "${payload.name}" berhasil diperbarui.`);
      }
      setFormModal(null);
    } catch (err) {
      setError(err.message || 'Gagal menyimpan data buyer.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setIsSubmitting(true);
    setError('');
    try {
      const res = await onDeleteBuyer?.(deleteTarget.id);
      if (res?.error) {
        setError(res.error);
        setIsSubmitting(false);
        return;
      }
      if (detailsBuyer?.id === deleteTarget.id) {
        setDetailsBuyer(null);
      }
      setNotice(`Buyer "${deleteTarget.name}" telah dihapus.`);
      setDeleteTarget(null);
    } catch (err) {
      setError(err.message || 'Gagal menghapus buyer.');
    } finally {
      setIsSubmitting(false);
    }
  }

  const currentDate = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date());

  return (
    <div className="dashboard-layout">
      <DashboardSidebar
        activePage="Buyers"
        warehouseName={warehouseName}
        open={navOpen}
        onClose={() => setNavOpen(false)}
        onNavigate={navigate}
      />
      <div className="dashboard-main">
        <WarehouseHeader
          manager={manager}
          search={query}
          onSearch={setQuery}
          onMenu={() => setNavOpen(true)}
          onSignOut={onSignOut}
          onViewProfile={() => onNavigate('settings-profile')}
          searchPlaceholder="Search buyer, contact, or address..."
          searchLabel="Search buyers"
        />

        <main className="dashboard-content suppliers-content">
          <div className="dashboard-intro">
            <div>
              <p>WAREHOUSE OPERATIONS</p>
              <h1>Buyers</h1>
              <p className="suppliers-description">
                Kelola profil pelanggan, kontak pengiriman, dan riwayat order Outbound.
              </p>
            </div>
            <div className="dashboard-date">
              <p>{currentDate}</p>
              <p>{warehouseName}</p>
            </div>
          </div>

          <section className="suppliers-metrics" aria-label="Buyers summary">
            <div className="suppliers-metric metric-green">
              <strong>{totalBuyers}</strong>
              <div>
                <h2>Total Buyers</h2>
                <p>Pelanggan terdaftar</p>
              </div>
            </div>
            <div className="suppliers-metric metric-green">
              <strong>{activeBuyers}</strong>
              <div>
                <h2>Active Buyers</h2>
                <p>Siap menerima pengiriman</p>
              </div>
            </div>
            <div className="suppliers-metric metric-neutral">
              <strong>{totalLinkedOrders}</strong>
              <div>
                <h2>Outbound Orders</h2>
                <p>Pengiriman terhubung</p>
              </div>
            </div>
            <div className="suppliers-metric metric-sand">
              <strong>{activeDeliveries}</strong>
              <div>
                <h2>In Progress</h2>
                <p>Sedang diproses atau dikirim</p>
              </div>
            </div>
          </section>

          <section className="suppliers-card">
            <div className="suppliers-card-header">
              <div>
                <h2>Buyer Directory</h2>
                <p>Daftar pelanggan Retail, Wholesale, Corporate, dan Distributor beserta riwayat pengiriman.</p>
              </div>
            </div>

            <div className="suppliers-filters buyers-filters">
              <div className="suppliers-search-box">
                <DashboardIcon name="search" size={18} />
                <input
                  aria-label="Search buyers"
                  placeholder="Cari nama buyer, PIC, telepon, atau alamat..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              <select
                aria-label="Filter buyer type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="All Types">All Types</option>
                {BUYER_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter buyer status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="All Statuses">All Statuses</option>
                {BUYER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                aria-label="Sort buyers"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="name-asc">Sort: Name (A-Z)</option>
                <option value="name-desc">Sort: Name (Z-A)</option>
                <option value="orders-desc">Sort: Most Outbound</option>
                <option value="newest">Sort: Newest Added</option>
              </select>

              <div className="suppliers-header-buttons">
                <button
                  type="button"
                  className="inbound-primary btn-new-supplier"
                  onClick={openCreateModal}
                  id="btn-add-buyer"
                  style={{ minHeight: '44px' }}
                >
                  + New Buyer
                </button>
              </div>
            </div>

            {notice && (
              <p role="status" className="form-notice" style={{ marginBottom: 16 }}>
                {notice}
              </p>
            )}

            <div className="suppliers-table-wrap">
              <table className="suppliers-table">
                <thead>
                  <tr>
                    <th>Buyer Name</th>
                    <th>Contact Person</th>
                    <th>Phone / WhatsApp</th>
                    <th>Address</th>
                    <th>Status</th>
                    <th>Outbound Orders</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((b) => {
                    const stats = buyerStats[b.id] || { shipments: [], activeShipments: [], totalUnits: 0 };
                    const isActive = (b.status || 'Active') === 'Active';

                    return (
                      <tr key={b.id}>
                        <td>
                          <div className="supplier-cell">
                            <div className="supplier-avatar">{getInitials(b.name)}</div>
                            <div className="supplier-info">
                              <strong>{b.name}</strong>
                              <small style={{ color: '#596153' }}>
                                ID: BUY-{String(b.id).padStart(3, '0')} · {b.buyer_type || 'Retail'}
                              </small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="supplier-contact">
                            <span className="supplier-contact-name">{b.contact_person || '-'}</span>
                            {b.email && <small style={{ color: '#596153' }}>{b.email}</small>}
                          </div>
                        </td>
                        <td>
                          {b.phone ? (
                            <a
                              href={`tel:${b.phone.replace(/[^0-9+]/g, '')}`}
                              className="supplier-phone-link"
                              title="Hubungi via telepon / WhatsApp"
                            >
                              {b.phone}
                            </a>
                          ) : (
                            <span style={{ color: '#596153' }}>-</span>
                          )}
                        </td>
                        <td>
                          <div className="supplier-address-cell" title={b.address || 'Belum ada alamat'}>
                            {b.address || '-'}
                          </div>
                        </td>
                        <td>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              padding: '4px 10px',
                              borderRadius: '999px',
                              fontSize: '12px',
                              fontWeight: 700,
                              background: isActive ? '#f0fdf4' : '#fef2f2',
                              color: isActive ? '#166534' : '#991b1b',
                              border: `1px solid ${isActive ? '#86efac' : '#fca5a5'}`,
                            }}
                          >
                            {isActive ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`badge-count ${stats.shipments.length === 0 ? 'zero' : ''}`}
                            style={{ minHeight: '36px' }}
                            onClick={() => setDetailsBuyer(b)}
                          >
                            {stats.shipments.length} {stats.shipments.length === 1 ? 'Order' : 'Orders'}
                          </button>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <div className="supplier-actions" style={{ justifyContent: 'center' }}>
                            <button
                              type="button"
                              className="btn-table-action"
                              style={{ minHeight: '38px' }}
                              onClick={() => setDetailsBuyer(b)}
                              title="Lihat detail buyer & riwayat outbound"
                            >
                              Details
                            </button>
                            <button
                              type="button"
                              className="btn-table-action"
                              style={{ minHeight: '38px' }}
                              onClick={() => openEditModal(b)}
                              title={`Edit data ${b.name}`}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn-table-action btn-po"
                              style={{ minHeight: '38px' }}
                              onClick={() => onNavigate('outbound')}
                              title={`Buka Outbound untuk ${b.name}`}
                            >
                              Outbound
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {!visible.length && (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: '36px 20px', color: '#596153' }}>
                        {buyers.length === 0 ? (
                          <span>Belum ada data buyer terdaftar.</span>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                            <span>Tidak ada buyer yang sesuai dengan pencarian atau filter saat ini.</span>
                            <button
                              type="button"
                              className="inbound-secondary"
                              style={{ minHeight: '44px' }}
                              onClick={() => {
                                setQuery('');
                                setTypeFilter('All Types');
                                setStatusFilter('All Statuses');
                              }}
                            >
                              Reset Filter
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="inventory-pagination" style={{ marginTop: 20 }}>
              <span>
                Showing {filtered.length ? (activePage - 1) * itemsPerPage + 1 : 0}-
                {Math.min(activePage * itemsPerPage, filtered.length)} of {filtered.length} buyers
              </span>
              <div>
                {Array.from({ length: totalPages }, (_, i) => (
                  <button
                    type="button"
                    key={i}
                    className={activePage === i + 1 ? 'active-page' : ''}
                    aria-label={`Buyers page ${i + 1}`}
                    onClick={() => setPage(i + 1)}
                  >
                    {i + 1}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={activePage === totalPages}
                  aria-label="Next buyers page"
                  onClick={() => setPage((p) => p + 1)}
                >
                  ›
                </button>
              </div>
            </div>
          </section>
        </main>
      </div>

      {/* Add / Edit Buyer Modal */}
      <dialog
        ref={formDialogRef}
        className="supplier-modal"
        aria-labelledby="buyer-modal-title"
        onCancel={() => setFormModal(null)}
      >
        <h2 id="buyer-modal-title">
          {formModal?.mode === 'create' ? 'Tambah Buyer Baru' : 'Edit Data Buyer'}
        </h2>
        <p className="modal-subtitle">
          {formModal?.mode === 'create'
            ? 'Masukkan profil pelanggan atau penerima barang untuk operasional Outbound.'
            : `Perbarui profil buyer ${formModal?.buyer?.name}.`}
        </p>

        <form onSubmit={handleSaveBuyer} noValidate>
          <div className="supplier-form-grid">
            <div className="supplier-form-field">
              <label htmlFor="buyer-name">
                Nama Buyer / Perusahaan <span className="required">*</span>
              </label>
              <input
                id="buyer-name"
                placeholder="Contoh: Toko Maju Jaya"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
              />
            </div>

            <div className="supplier-form-field">
              <label htmlFor="buyer-type">Tipe Buyer</label>
              <select
                id="buyer-type"
                value={formData.buyer_type}
                onChange={(e) => setFormData({ ...formData, buyer_type: e.target.value })}
              >
                {BUYER_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="supplier-form-field">
              <label htmlFor="buyer-contact">Nama Kontak Person (PIC)</label>
              <input
                id="buyer-contact"
                placeholder="Contoh: Andi Wijaya"
                value={formData.contact_person}
                onChange={(e) => setFormData({ ...formData, contact_person: e.target.value })}
              />
            </div>

            <div className="supplier-form-field">
              <label htmlFor="buyer-status">Status</label>
              <select
                id="buyer-status"
                value={formData.status}
                onChange={(e) => setFormData({ ...formData, status: e.target.value })}
              >
                {BUYER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="supplier-form-field">
              <label htmlFor="buyer-email">Alamat Email</label>
              <input
                id="buyer-email"
                type="email"
                placeholder="email@perusahaan.com"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              />
            </div>

            <div className="supplier-form-field">
              <label htmlFor="buyer-phone">Nomor Telepon / WhatsApp</label>
              <input
                id="buyer-phone"
                type="tel"
                placeholder="Contoh: 0812-3456-7890"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              />
            </div>

            <div className="supplier-form-field full-width">
              <label htmlFor="buyer-address">Alamat Pengiriman</label>
              <textarea
                id="buyer-address"
                placeholder="Alamat lengkap tujuan pengiriman..."
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                rows={2}
                style={{ minHeight: '64px' }}
              />
            </div>

            <div className="supplier-form-field full-width">
              <label htmlFor="buyer-notes">Catatan Khusus</label>
              <textarea
                id="buyer-notes"
                placeholder="Jam terima barang, syarat dokumen, atau catatan pengiriman..."
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                rows={2}
                style={{ minHeight: '64px' }}
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="field-error" style={{ marginTop: 16 }}>
              {error}
            </p>
          )}

          <div
            className="supplier-modal-actions"
            style={{ justifyContent: formModal?.mode === 'edit' ? 'space-between' : 'flex-end', width: '100%' }}
          >
            {formModal?.mode === 'edit' && (
              <button
                type="button"
                className="btn-modal-delete"
                style={{ minHeight: '44px' }}
                onClick={() => {
                  const targetBuyer = formModal.buyer;
                  setFormModal(null);
                  setError('');
                  setDeleteTarget(targetBuyer);
                }}
                disabled={isSubmitting}
              >
                Hapus Buyer
              </button>
            )}
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <button
                type="button"
                className="inbound-secondary"
                style={{ minHeight: '44px' }}
                onClick={() => setFormModal(null)}
                disabled={isSubmitting}
              >
                Batal
              </button>
              <button
                type="submit"
                className="inbound-primary"
                style={{ minHeight: '44px' }}
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Menyimpan...' : formModal?.mode === 'create' ? 'Tambah Buyer' : 'Simpan Perubahan'}
              </button>
            </div>
          </div>
        </form>
      </dialog>

      {/* Delete Confirmation Modal */}
      <dialog
        ref={deleteDialogRef}
        className="supplier-modal"
        aria-labelledby="buyer-delete-title"
        onCancel={() => setDeleteTarget(null)}
      >
        <h2 id="buyer-delete-title" style={{ color: '#dc2626' }}>
          Hapus Buyer
        </h2>
        <p className="modal-subtitle">
          Apakah Anda yakin ingin menghapus buyer <strong>{deleteTarget?.name}</strong>?
        </p>

        {deleteTarget && (
          <div className="delete-warning-box">
            <strong>Perhatian:</strong>
            {(buyerStats[deleteTarget.id]?.shipments.length || 0) > 0 ? (
              <p style={{ margin: 0 }}>
                Buyer ini terhubung dengan{' '}
                <strong>{buyerStats[deleteTarget.id]?.shipments.length} pengiriman Outbound</strong>.
                Menghapus data buyer tidak menghapus riwayat pengiriman, tetapi profil kontak tidak lagi tersedia di direktori.
              </p>
            ) : (
              <p style={{ margin: 0 }}>
                Tindakan ini permanen dan akan menghapus data kontak buyer dari database.
              </p>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="field-error" style={{ marginTop: 12 }}>
            {error}
          </p>
        )}

        <div className="supplier-modal-actions">
          <button
            type="button"
            className="inbound-secondary"
            style={{ minHeight: '44px' }}
            onClick={() => setDeleteTarget(null)}
            disabled={isSubmitting}
          >
            Batal
          </button>
          <button
            type="button"
            className="inbound-primary"
            style={{ background: '#dc2626', borderColor: '#dc2626', minHeight: '44px' }}
            onClick={handleConfirmDelete}
            disabled={isSubmitting}
          >
            {isSubmitting ? 'Menghapus...' : 'Ya, Hapus Buyer'}
          </button>
        </div>
      </dialog>

      {/* Details & Linked Outbound Modal */}
      <dialog
        ref={detailsDialogRef}
        className="supplier-modal supplier-details-modal"
        aria-labelledby="buyer-details-title"
        onCancel={() => setDetailsBuyer(null)}
      >
        {detailsBuyer && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18, gap: 16 }}>
              <div>
                <h2 id="buyer-details-title" style={{ margin: 0, fontSize: 24 }}>
                  {detailsBuyer.name}
                </h2>
                <p className="modal-subtitle" style={{ margin: '4px 0 0', fontSize: 13, color: '#596153' }}>
                  Buyer ID: BUY-{String(detailsBuyer.id).padStart(3, '0')} · {detailsBuyer.buyer_type || 'Retail'} · Status:{' '}
                  {detailsBuyer.status || 'Active'}
                </p>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <button
                  type="button"
                  className="inbound-secondary"
                  style={{ minHeight: '44px' }}
                  onClick={() => {
                    const target = detailsBuyer;
                    setDetailsBuyer(null);
                    openEditModal(target);
                  }}
                >
                  Edit Profil
                </button>
                <button
                  type="button"
                  className="inbound-primary"
                  style={{ minHeight: '44px' }}
                  onClick={() => {
                    setDetailsBuyer(null);
                    onNavigate('outbound');
                  }}
                >
                  Buka Outbound
                </button>
              </div>
            </div>

            <dl className="supplier-details-meta">
              <div className="meta-item">
                <dt>PIC / Kontak</dt>
                <dd>{detailsBuyer.contact_person || '-'}</dd>
              </div>
              <div className="meta-item">
                <dt>Telepon / WhatsApp</dt>
                <dd>{detailsBuyer.phone || '-'}</dd>
              </div>
              <div className="meta-item">
                <dt>Email</dt>
                <dd>{detailsBuyer.email || '-'}</dd>
              </div>
              <div className="meta-item meta-item-address">
                <dt>Alamat Pengiriman</dt>
                <dd title={detailsBuyer.address || ''}>{detailsBuyer.address || '-'}</dd>
              </div>
              <div className="meta-item meta-item-address">
                <dt>Catatan</dt>
                <dd title={detailsBuyer.notes || ''}>{detailsBuyer.notes || '-'}</dd>
              </div>
            </dl>

            <h3 style={{ margin: '8px 0 12px', fontSize: '15px', color: '#191d17' }}>
              Riwayat Pengiriman Outbound ({buyerStats[detailsBuyer.id]?.shipments.length || 0})
            </h3>

            <div className="suppliers-table-wrap">
              <table className="supplier-subtable">
                <thead>
                  <tr>
                    <th>Outbound ID</th>
                    <th>Reference</th>
                    <th>Tanggal</th>
                    <th>Units</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(buyerStats[detailsBuyer.id]?.shipments || []).map((out) => (
                    <tr key={out.id}>
                      <td><strong>{out.id}</strong></td>
                      <td>{out.reference || '-'}</td>
                      <td>{out.date || '-'}</td>
                      <td>{out.units || 0}</td>
                      <td>{out.status}</td>
                      <td>
                        <button
                          type="button"
                          className="btn-table-action"
                          style={{ minHeight: '36px' }}
                          onClick={() => {
                            setDetailsBuyer(null);
                            onNavigate('outbound', { id: out.id });
                          }}
                        >
                          Detail Outbound
                        </button>
                      </td>
                    </tr>
                  ))}
                  {(buyerStats[detailsBuyer.id]?.shipments.length || 0) === 0 && (
                    <tr>
                      <td colSpan="6" style={{ textAlign: 'center', padding: '24px', color: '#596153' }}>
                        Belum ada pengiriman Outbound yang tercatat untuk buyer ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="supplier-modal-actions">
              <button
                type="button"
                className="inbound-secondary"
                style={{ minHeight: '44px' }}
                onClick={() => setDetailsBuyer(null)}
              >
                Tutup
              </button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}

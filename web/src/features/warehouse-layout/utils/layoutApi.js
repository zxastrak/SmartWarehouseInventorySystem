/**
 * Konfigurasi API & Token Autentikasi terpusat untuk seluruh modul Warehouse Layout.
 * Menghindari hardcode URL localhost maupun urutan pembacaan token yang tidak konsisten.
 */

export const LAYOUT_API_BASE_URL = import.meta.env?.VITE_API_URL || '/api';

export function getLayoutAuthToken() {
  try {
    return (
      localStorage.getItem('susuno_token') ||
      localStorage.getItem('susuno_auth_token') ||
      'demo_token'
    );
  } catch {
    return 'demo_token';
  }
}

export function getLayoutAuthHeaders(extra = {}) {
  return {
    Authorization: `Bearer ${getLayoutAuthToken()}`,
    Accept: 'application/json',
    ...extra,
  };
}

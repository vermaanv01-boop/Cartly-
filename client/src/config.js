const meta = typeof document !== 'undefined'
  ? document.querySelector('meta[name="cartly-api-base-url"]')
  : null;

const configured = typeof window !== 'undefined'
  ? (window.CARTLY_API_BASE_URL || (typeof localStorage !== 'undefined' ? localStorage.getItem('cartlyApiBaseUrl') : '') || '')
  : '';

const base = String(configured || (meta && meta.content) || '').trim().replace(/\/+$/, '');

export const API_BASE_URL = base;
export const TOKEN_STORAGE_KEY = 'cartlyToken';
export const USER_STORAGE_KEY = 'cartlyUser';

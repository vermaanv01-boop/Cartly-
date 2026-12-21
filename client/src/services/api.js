import { API_BASE_URL } from './config.js';

export async function apiRequest(path, options = {}) {
  const suffix = String(path).startsWith('/') ? String(path) : `/${String(path)}`;
  const response = await fetch(`${API_BASE_URL}${suffix}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || 'Request failed');
  }
  return data;
}

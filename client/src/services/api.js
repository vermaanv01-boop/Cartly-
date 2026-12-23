import { API_BASE_URL } from '../config.js';
import { clearSession, getToken } from '../session.js';

export class ApiError extends Error {
  constructor(message, { status = 0, data = {}, errors = [] } = {}) {
    super(message || 'Request failed');
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.errors = errors;
  }
}

const errorMessage = (data, status) => {
  if (status === 401 && data && /expired/i.test(String(data.message || ''))) {
    return 'Your session has expired. Please sign in again.';
  }
  if (status === 401) return 'Your session is no longer valid. Please sign in again.';
  if (data && Array.isArray(data.errors) && data.errors.length) {
    const field = data.errors[0].field;
    return data.errors[0].message || (field ? `Invalid ${field}` : 'Validation failed');
  }
  return (data && data.message) || 'Request failed';
};

export async function apiRequest(path, options = {}) {
  const suffix = String(path).startsWith('/') ? String(path) : `/${String(path)}`;
  const { auth = true, clearUnauthorized = true, headers: optionHeaders = {}, ...fetchOptions } = options;
  const headers = { 'Content-Type': 'application/json', ...optionHeaders };

  if (auth && !headers.Authorization && !headers.authorization) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${suffix}`, { ...fetchOptions, headers });
  } catch (_) {
    throw new ApiError('Unable to reach the server. Please try again.');
  }
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401 && clearUnauthorized) clearSession();
    throw new ApiError(errorMessage(data, response.status), {
      status: response.status,
      data,
      errors: Array.isArray(data.errors) ? data.errors : []
    });
  }

  return data;
}

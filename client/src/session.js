import { TOKEN_STORAGE_KEY, USER_STORAGE_KEY } from './config.js';

const listeners = new Set();

const storage = () => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch (_) {
    return null;
  }
};

const readToken = () => {
  const store = storage();
  try {
    return store ? (store.getItem(TOKEN_STORAGE_KEY) || '') : '';
  } catch (_) {
    return '';
  }
};

const readUser = () => {
  const store = storage();
  try {
    const raw = store ? store.getItem(USER_STORAGE_KEY) : '';
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
};

const decodePayload = (jwtToken) => {
  const part = String(jwtToken || '').split('.')[1];
  if (!part) return null;
  try {
    const normalized = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const json = atob(padded);
    return JSON.parse(json);
  } catch (_) {
    return null;
  }
};

const isTokenExpired = (jwtToken) => {
  const payload = decodePayload(jwtToken);
  const exp = payload && Number(payload.exp);
  if (!exp) return false;
  return Date.now() >= exp * 1000;
};

let token = readToken();
let user = readUser();
if (token && isTokenExpired(token)) {
  token = '';
  user = null;
}

const persist = () => {
  const store = storage();
  if (!store) return;
  try {
    if (token) store.setItem(TOKEN_STORAGE_KEY, token);
    else store.removeItem(TOKEN_STORAGE_KEY);
    if (user) store.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    else store.removeItem(USER_STORAGE_KEY);
  } catch (_) {
    return;
  }
};

const notify = () => {
  const snapshot = getSession();
  listeners.forEach((listener) => listener(snapshot));
};

export function getSession() {
  return { token, user, isAuthenticated: Boolean(token) && !isTokenExpired(token) };
}

export function getToken() {
  if (token && isTokenExpired(token)) {
    clearSession();
    return '';
  }
  return token;
}

export function getUser() {
  return user;
}

export function isAuthenticated() {
  return Boolean(token) && !isTokenExpired(token);
}

export function getTokenExpiry() {
  const payload = decodePayload(token);
  return payload && payload.exp ? payload.exp * 1000 : null;
}

export function setSession(nextToken, nextUser = null) {
  token = String(nextToken || '');
  user = nextUser || null;
  if (token && isTokenExpired(token)) {
    token = '';
    user = null;
  }
  persist();
  notify();
}

export function setUser(nextUser) {
  user = nextUser || null;
  persist();
  notify();
}

export function clearSession() {
  token = '';
  user = null;
  persist();
  notify();
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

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

let token = readToken();
let user = readUser();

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
  return { token, user, isAuthenticated: Boolean(token) };
}

export function getToken() {
  return token;
}

export function getUser() {
  return user;
}

export function isAuthenticated() {
  return Boolean(token);
}

export function setSession(nextToken, nextUser = null) {
  token = String(nextToken || '');
  user = nextUser || null;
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

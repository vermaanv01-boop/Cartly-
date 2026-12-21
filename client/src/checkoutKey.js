const storage = () => {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch (_) {
    return null;
  }
};

const fallback = new Map();

const storageKey = (userId) => `cartlyCheckoutKey:${String(userId || 'anonymous')}`;

const newKey = () => {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return `chk_${globalThis.crypto.randomUUID()}`;
  }
  return `chk_${Date.now()}_${Math.random().toString(36).slice(2)}`;
};

export function ensureCheckoutKey(userId) {
  const key = storageKey(userId);
  const store = storage();
  let value = '';
  try {
    value = store ? (store.getItem(key) || '') : (fallback.get(key) || '');
  } catch (_) {
    value = '';
  }
  if (value && value.length <= 128) return value;

  value = newKey().slice(0, 128);
  try {
    if (store) store.setItem(key, value);
    else fallback.set(key, value);
  } catch (_) {
    fallback.set(key, value);
  }
  return value;
}

export function clearCheckoutKey(userId) {
  const key = storageKey(userId);
  const store = storage();
  try {
    if (store) store.removeItem(key);
  } catch (_) {
    return;
  }
  fallback.delete(key);
}

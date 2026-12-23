import { isAuthenticated } from './session.js';
import { escapeHtml } from './ui.js';

const normalizePath = (path) => {
  const clean = String(path || '').split('?')[0].replace(/\/+$/, '');
  return clean.startsWith('/') ? (clean || '/') : `/${clean}`;
};

const parseLocation = () => {
  const raw = String(globalThis.location?.hash || '').replace(/^#/, '') || '/';
  const [pathPart, search = ''] = raw.split('?');
  const params = Object.fromEntries(new URLSearchParams(search));
  return { path: normalizePath(pathPart), search, params };
};

const matchPath = (routePath, path) => {
  const expected = routePath.split('/').filter(Boolean);
  const actual = path.split('/').filter(Boolean);
  if (expected.length !== actual.length) return null;

  const params = {};
  for (let index = 0; index < expected.length; index += 1) {
    if (expected[index].startsWith(':')) {
      params[expected[index].slice(1)] = decodeURIComponent(actual[index]);
    } else if (expected[index] !== actual[index]) {
      return null;
    }
  }
  return params;
};

const safeNextPath = (value, fallback = '/') => {
  const next = String(value || '').trim();
  if (!next.startsWith('/') || next.startsWith('//')) return fallback;
  return next;
};

export function createRouter({ outlet, routes, fallback, afterRender }) {
  let rendering = false;
  let queued = false;

  const render = async () => {
    if (rendering) {
      queued = true;
      return;
    }
    rendering = true;

    const location = parseLocation();
    const match = routes
      .map((route) => ({ route, params: matchPath(route.path, location.path) }))
      .find((entry) => entry.params !== null);
    const route = match ? match.route : null;
    const params = { ...(match ? match.params : {}), ...location.params };

    if (route && route.requiresAuth && !isAuthenticated()) {
      const next = `${location.path}${location.search ? `?${location.search}` : ''}`;
      rendering = false;
      navigate(`/login?next=${encodeURIComponent(next)}`, { replace: true });
      return;
    }

    if (route && route.guestOnly && isAuthenticated()) {
      rendering = false;
      navigate(safeNextPath(params.next, '/'), { replace: true });
      return;
    }

    outlet.innerHTML = '<div class="state-message info" role="status" aria-live="polite">Loading...</div>';

    try {
      if (route) await route.render(outlet, { ...location, params });
      else if (fallback) await fallback(outlet, { ...location, params });
      else outlet.innerHTML = '<section class="card"><h1>Page not found</h1></section>';
      if (afterRender) afterRender(location);
    } catch (error) {
      outlet.innerHTML = `<section class="card"><h1>Unable to load page</h1><p class="state-message error" role="alert">${escapeHtml(error && error.message ? error.message : error)}</p></section>`;
    } finally {
      rendering = false;
      if (queued) {
        queued = false;
        render();
      }
    }
  };

  const navigate = (to, { replace = false } = {}) => {
    const path = String(to || '/').startsWith('/') ? String(to) : `/${String(to || '')}`;
    const target = `#${path}`;
    if (globalThis.location.hash === target) {
      render();
      return;
    }
    if (replace && globalThis.history) globalThis.history.replaceState(null, '', target);
    else globalThis.location.hash = target;
    if (replace) render();
  };

  if (globalThis.window) globalThis.window.addEventListener('hashchange', render);

  return { render, navigate };
}

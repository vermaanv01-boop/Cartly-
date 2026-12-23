import { logoutUser } from '../services/auth.js';
import { getCart } from '../services/cart.js';
import { clearSession, getSession, subscribe } from '../session.js';
import { escapeHtml } from '../ui.js';

const links = [
  { path: '/', label: 'Home' },
  { path: '/products', label: 'Products' },
  { path: '/cart', label: 'Cart' },
  { path: '/wishlist', label: 'Wishlist' },
  { path: '/orders', label: 'Orders', requiresAuth: true },
  { path: '/pay', label: 'Pay' },
  { path: '/profile', label: 'Profile', requiresAuth: true }
];

export function createHeader(root, { navigate }) {
  let busy = false;
  let message = '';
  let cartCount = null;
  let cartRequest = 0;

  const refreshCartCount = async () => {
    const session = getSession();
    const requestId = ++cartRequest;
    if (!session.isAuthenticated) {
      cartCount = null;
      render();
      return;
    }
    try {
      const result = await getCart();
      if (requestId !== cartRequest) return;
      const items = Array.isArray(result.cart?.items) ? result.cart.items : [];
      cartCount = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
    } catch (_) {
      if (requestId !== cartRequest) return;
      cartCount = null;
    }
    render();
  };

  const render = () => {
    const session = getSession();
    const activePath = String(globalThis.location?.hash || '#/').replace(/^#/, '').split('?')[0];
    const nav = links
      .filter((link) => !link.requiresAuth || session.isAuthenticated)
      .map((link) => {
        const active = activePath === link.path || (link.path !== '/' && activePath.startsWith(`${link.path}/`));
        const label = link.path === '/cart' && session.isAuthenticated && typeof cartCount === 'number'
          ? `Cart (${cartCount})`
          : link.label;
        return `<a href="#${link.path}" class="nav-link${active ? ' active' : ''}">${escapeHtml(label)}</a>`;
      })
      .join('');

    root.innerHTML = `
      <div class="header-inner">
        <a class="brand" href="#/">Cartly</a>
        <nav class="nav" aria-label="Primary">${nav}</nav>
        <div class="account-area">
          ${session.isAuthenticated
            ? `<span class="account-name">Signed in as ${escapeHtml(session.user?.full_name || session.user?.email || 'Account')}</span>
               <button type="button" class="link-button" data-action="logout" ${busy ? 'disabled' : ''}>${busy ? 'Signing out...' : 'Sign out'}</button>`
            : `<a class="nav-link" href="#/login">Sign in</a>
               <a class="button small" href="#/register">Create account</a>`}
        </div>
      </div>
      ${message ? `<div class="header-message" role="status" aria-live="polite">${escapeHtml(message)}</div>` : ''}
    `;

    const logout = root.querySelector('[data-action="logout"]');
    if (logout) logout.addEventListener('click', onLogout);
  };

  const onLogout = async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    message = '';
    render();

    try {
      await logoutUser();
      clearSession();
      busy = false;
      message = 'Signed out.';
      render();
      navigate('/');
    } catch (error) {
      busy = false;
      if (error && error.status === 401) {
        clearSession();
        message = 'Signed out.';
        render();
        navigate('/login');
        return;
      }
      message = error && error.message ? error.message : 'Unable to sign out';
      render();
    }
  };

  subscribe(() => {
    render();
    refreshCartCount();
  });
  if (globalThis.window) {
    globalThis.window.addEventListener('hashchange', render);
    globalThis.window.addEventListener('cartly:cart-changed', refreshCartCount);
  }
  render();
  refreshCartCount();

  return { render };
}

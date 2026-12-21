import { createHeader } from './components/header.js';
import { getCurrentUser } from './services/auth.js';
import { clearSession, getToken, setUser } from './session.js';
import { renderAuthPage } from './pages/authPage.js';
import { renderCartPage } from './pages/cartPage.js';
import { renderHomePage } from './pages/homePage.js';
import { renderNotFoundPage } from './pages/notFoundPage.js';
import { renderPaymentPage } from './pages/paymentPage.js';
import { renderProductPage } from './pages/productPage.js';
import { renderProductsPage } from './pages/productsPage.js';
import { renderWishlistPage } from './pages/wishlistPage.js';
import { createRouter } from './router.js';

const routes = [
  { path: '/', render: renderHomePage },
  { path: '/login', render: (root, location) => renderAuthPage(root, { ...location, mode: 'login' }) },
  { path: '/register', render: (root, location) => renderAuthPage(root, { ...location, mode: 'register' }) },
  { path: '/products', render: renderProductsPage },
  { path: '/product/:product_code', render: renderProductPage },
  { path: '/cart', requiresAuth: true, render: renderCartPage },
  { path: '/wishlist', requiresAuth: true, render: renderWishlistPage },
  { path: '/pay', requiresAuth: true, render: renderPaymentPage }
];

const hydrateSession = async () => {
  if (!getToken()) return;
  try {
    const result = await getCurrentUser();
    setUser(result.user);
  } catch (error) {
    if (error && error.status === 401) clearSession();
  }
};

document.addEventListener('DOMContentLoaded', async () => {
  const headerRoot = document.getElementById('site-header');
  const outlet = document.getElementById('view');

  const router = createRouter({
    outlet,
    routes,
    fallback: renderNotFoundPage,
    afterRender: () => {
      if (globalThis.window && window.scrollTo) window.scrollTo(0, 0);
    }
  });

  if (headerRoot) createHeader(headerRoot, { navigate: router.navigate });

  outlet.dataset.ready = 'true';
  await hydrateSession();
  router.render();
});

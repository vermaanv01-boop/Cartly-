import { createHeader } from './components/header.js';
import { getCurrentUser } from './services/auth.js';
import { clearSession, getToken, setUser } from './session.js';
import { renderAuthPage } from './pages/authPage.js';
import { renderCartPage } from './pages/cartPage.js';
import { renderCheckoutPage } from './pages/checkoutPage.js';
import { renderHomePage } from './pages/homePage.js';
import { renderNotFoundPage } from './pages/notFoundPage.js';
import { renderOrderPage } from './pages/orderPage.js';
import { renderOrdersPage } from './pages/ordersPage.js';
import { renderPaymentPage } from './pages/paymentPage.js';
import { renderProductPage } from './pages/productPage.js';
import { renderProductsPage } from './pages/productsPage.js';
import { renderProfilePage } from './pages/profilePage.js';
import { renderWishlistPage } from './pages/wishlistPage.js';
import { createRouter } from './router.js';

let router;
const navigate = (...args) => router.navigate(...args);

const routes = [
  { path: '/', render: renderHomePage },
  { path: '/login', guestOnly: true, render: (root, location) => renderAuthPage(root, { ...location, mode: 'login', navigate }) },
  { path: '/register', guestOnly: true, render: (root, location) => renderAuthPage(root, { ...location, mode: 'register', navigate }) },
  { path: '/products', render: (root, location) => renderProductsPage(root, { ...location, navigate }) },
  { path: '/product/:product_code', render: (root, location) => renderProductPage(root, { ...location, navigate }) },
  { path: '/profile', requiresAuth: true, render: (root, location) => renderProfilePage(root, { ...location, navigate }) },
  { path: '/cart', requiresAuth: true, render: (root, location) => renderCartPage(root, { ...location, navigate }) },
  { path: '/checkout', requiresAuth: true, render: (root, location) => renderCheckoutPage(root, { ...location, navigate }) },
  { path: '/orders', requiresAuth: true, render: (root, location) => renderOrdersPage(root, { ...location, navigate }) },
  { path: '/order/:id', requiresAuth: true, render: (root, location) => renderOrderPage(root, { ...location, navigate }) },
  { path: '/wishlist', requiresAuth: true, render: (root, location) => renderWishlistPage(root, { ...location, navigate }) },
  { path: '/pay', requiresAuth: true, render: (root, location) => renderPaymentPage(root, { ...location, navigate }) }
];

const hydrateSession = async () => {
  if (!getToken()) return;
  try {
    const result = await getCurrentUser();
    if (result && result.user) setUser(result.user);
  } catch (error) {
    if (error && error.status === 401) {
      clearSession();
      if (router) router.render();
    }
  }
};

document.addEventListener('DOMContentLoaded', async () => {
  const headerRoot = document.getElementById('site-header');
  const outlet = document.getElementById('view');

  router = createRouter({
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

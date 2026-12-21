import { getSession } from '../session.js';
import { escapeHtml } from '../ui.js';

export function renderHomePage(root) {
  const { isAuthenticated, user } = getSession();

  root.innerHTML = `
    <section class="card hero">
      <h1>${isAuthenticated ? `Welcome back, ${escapeHtml(user?.full_name || 'shopper')}` : 'Shop with Cartly'}</h1>
      <p class="muted">Browse products, manage your cart and wishlist, place orders and pay securely with Razorpay Test Mode.</p>
      <div class="actions">
        <a class="button" href="#/products">Browse products</a>
        ${isAuthenticated
          ? '<a class="button secondary" href="#/pay">Pay for an order</a>'
          : '<a class="button secondary" href="#/register">Create account</a><a class="button secondary" href="#/login">Sign in</a>'}
      </div>
    </section>
    <section class="card">
      <h2>Getting started</h2>
      <ol class="steps">
        <li>Sign in or create an account.</li>
        <li>Add products to your cart and place an order.</li>
        <li>Pay securely from the order flow.</li>
      </ol>
    </section>
  `;
}

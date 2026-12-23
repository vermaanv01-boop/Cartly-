import { clearCart, getCart, removeCartItem, updateCartItem } from '../services/cart.js';
import { escapeHtml, formatPrice, safeImageUrl, setStatus } from '../ui.js';

const errorText = (error) => {
  const base = error && error.message ? error.message : 'Unable to update cart';
  return error && error.details && error.details.available !== undefined
    ? `${base}. Available: ${error.details.available}.`
    : base;
};

export async function renderCartPage(root, { navigate } = {}) {
  root.innerHTML = `
    <section class="card">
      <div class="page-header">
        <div>
          <h1>Your cart</h1>
          <p class="muted">Review items, update quantities, and proceed to checkout.</p>
        </div>
      </div>
      <div class="status-message info" role="status" aria-live="polite">Loading cart...</div>
      <div class="cart-content"></div>
    </section>
  `;

  const status = root.querySelector('.status-message');
  const content = root.querySelector('.cart-content');
  let cart = { items: [], totalAmount: 0 };
  let busy = false;

  const notifyCartChanged = () => {
    if (globalThis.window) globalThis.window.dispatchEvent(new CustomEvent('cartly:cart-changed'));
  };

  const render = () => {
    if (!cart.items.length) {
      content.innerHTML = `
        <div class="state-message info">Your cart is empty.</div>
        <div class="actions"><a class="button" href="#/products">Browse products</a></div>
      `;
      return;
    }

    const hasIssues = cart.items.some((item) => {
      const p = item.product || {};
      return (Number(p.stock) || 0) <= 0 || Number(item.quantity) > (Number(p.stock) || 0);
    });

    content.innerHTML = `
      <div class="cart-list">
        ${cart.items.map((item) => {
          const product = item.product || {};
          const stock = Math.max(0, Number(product.stock) || 0);
          const max = Math.min(stock || 0, 1000);
          const href = `#/product/${encodeURIComponent(product.product_code || '')}`;
          const image = safeImageUrl((product.images || [])[0]);
          const outOfStock = stock <= 0;
          const overStock = !outOfStock && Number(item.quantity) > stock;
          return `
            <article class="cart-row" data-code="${escapeHtml(product.product_code || '')}">
              <a class="cart-thumb-link" href="${href}" aria-label="View ${escapeHtml(product.name || 'product')}">
                ${image ? `<img class="cart-thumb" src="${escapeHtml(image)}" alt="${escapeHtml(product.name || 'Product')}" loading="lazy" />` : '<div class="cart-thumb placeholder">No image</div>'}
              </a>
              <div>
                <h3><a href="${href}">${escapeHtml(product.name || 'Product')}</a></h3>
                <p class="muted">${escapeHtml(product.product_code || '')}</p>
                ${outOfStock ? '<p class="field-error">Out of stock. Remove this item to proceed.</p>' : ''}
                ${overStock ? `<p class="field-error">Only ${stock} available. Update quantity.</p>` : ''}
                ${!outOfStock && !overStock ? `<p class="muted small-note">${stock} in stock</p>` : ''}
              </div>
              <div>
                <label class="quantity-label">Quantity
                  <input type="number" min="1" max="${Math.max(1, max)}" value="${Number(item.quantity)}" data-quantity="${escapeHtml(product.product_code || '')}" ${outOfStock ? 'disabled' : ''} />
                </label>
              </div>
              <div class="cart-price">
                <span class="muted">Price</span>
                <strong>${formatPrice(item.price)}</strong>
              </div>
              <div class="cart-price">
                <span class="muted">Line total</span>
                <strong>${formatPrice(Number(item.price) * Number(item.quantity))}</strong>
              </div>
              <div class="cart-actions">
                <button type="button" class="button secondary small" data-action="update" data-code="${escapeHtml(product.product_code || '')}" ${outOfStock ? 'disabled' : ''}>Update</button>
                <button type="button" class="button secondary small" data-action="remove" data-code="${escapeHtml(product.product_code || '')}">Remove</button>
              </div>
            </article>
          `;
        }).join('')}
      </div>
      <div class="cart-summary">
        <div>
          <p class="muted">Items: ${cart.items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0)}</p>
          <p class="muted">Prices and availability are confirmed by the server.</p>
        </div>
        <div class="cart-summary-right">
          <strong>Total: ${formatPrice(cart.totalAmount)}</strong>
          <div class="actions">
            <button type="button" class="button secondary" data-action="clear">Clear cart</button>
            <button type="button" class="button" data-action="checkout" ${hasIssues ? 'disabled' : ''}>Checkout</button>
          </div>
        </div>
      </div>
      ${hasIssues ? '<div class="state-message error" role="alert">Resolve out-of-stock or quantity issues before checkout.</div>' : ''}
    `;
  };

  const setBusy = (value) => {
    busy = value;
    content.querySelectorAll('input, button').forEach((field) => {
      field.disabled = value;
    });
  };

  const load = async () => {
    const result = await getCart();
    cart = result.cart || { items: [], totalAmount: 0 };
    render();
    notifyCartChanged();
    return cart;
  };

  try {
    await load();
    setStatus(status, 'success', cart.items.length ? 'Cart loaded.' : 'Your cart is empty.');
  } catch (error) {
    content.innerHTML = '<div class="state-message error" role="alert">Unable to load cart.</div>';
    setStatus(status, 'error', errorText(error));
    return;
  }

  content.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button || busy) return;

    const action = button.dataset.action;
    if (action === 'checkout') {
      if (navigate) navigate('/checkout');
      return;
    }
    if (action === 'clear' && !globalThis.confirm('Clear all items from your cart?')) return;

    setBusy(true);
    try {
      if (action === 'update') {
        const input = Array.from(content.querySelectorAll('[data-quantity]'))
          .find((field) => field.dataset.quantity === button.dataset.code);
        const quantity = Number(input && input.value);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
          throw new Error('Quantity must be between 1 and 1000');
        }
        await updateCartItem(button.dataset.code, quantity);
      } else if (action === 'remove') {
        await removeCartItem(button.dataset.code);
      } else if (action === 'clear') {
        await clearCart();
      } else {
        setBusy(false);
        return;
      }

      await load();
      setStatus(status, 'success', action === 'clear' ? 'Cart cleared.' : 'Cart updated.');
    } catch (error) {
      setStatus(status, 'error', errorText(error));
      try { await load(); } catch (_) { /* keep current message */ }
    } finally {
      if (content.isConnected) setBusy(false);
    }
  });
}

import { clearCart, getCart, removeCartItem, updateCartItem } from '../services/cart.js';
import { escapeHtml, formatPrice, setStatus } from '../ui.js';

const errorText = (error) => {
  const base = error && error.message ? error.message : 'Unable to update cart';
  return error && error.details && error.details.available !== undefined ? `${base}: ${error.details.available} available` : base;
};

export async function renderCartPage(root) {
  root.innerHTML = `
    <section class="card">
      <h1>Your cart</h1>
      <div class="status-message info" role="status" aria-live="polite">Loading cart…</div>
      <div class="cart-content"></div>
    </section>
  `;

  const status = root.querySelector('.status-message');
  const content = root.querySelector('.cart-content');
  let cart = { items: [], totalAmount: 0 };
  let busy = false;

  const render = () => {
    if (!cart.items.length) {
      content.innerHTML = `
        <div class="state-message info">Your cart is empty.</div>
        <div class="actions"><a class="button" href="#/products">Browse products</a></div>
      `;
      return;
    }

    content.innerHTML = `
      <div class="cart-list">
        ${cart.items.map((item) => {
          const product = item.product || {};
          const max = Math.min(Number(product.stock) || 0, 1000);
          const href = `#/product/${encodeURIComponent(product.product_code || '')}`;
          return `
            <article class="cart-row" data-code="${escapeHtml(product.product_code || '')}">
              <div>
                <h3><a href="${href}">${escapeHtml(product.name || 'Product')}</a></h3>
                <p class="muted">${escapeHtml(product.product_code || '')}</p>
              </div>
              <div>
                <label class="quantity-label">Quantity
                  <input type="number" min="1" max="${max}" value="${Number(item.quantity)}" data-quantity="${escapeHtml(product.product_code || '')}" />
                </label>
              </div>
              <strong>${formatPrice(item.price)}</strong>
              <strong>${formatPrice(Number(item.price) * Number(item.quantity))}</strong>
              <button type="button" class="button secondary small" data-action="update" data-code="${escapeHtml(product.product_code || '')}">Update</button>
              <button type="button" class="button secondary small" data-action="remove" data-code="${escapeHtml(product.product_code || '')}">Remove</button>
            </article>
          `;
        }).join('')}
      </div>
      <div class="cart-summary">
        <strong>Total: ${formatPrice(cart.totalAmount)}</strong>
        <button type="button" class="button secondary" data-action="clear">Clear cart</button>
      </div>
    `;
  };

  const setBusy = (value) => {
    busy = value;
    content.querySelectorAll('input, button').forEach((field) => {
      field.disabled = value;
    });
  };

  try {
    const result = await getCart();
    cart = result.cart || cart;
    render();
    setStatus(status, 'success', cart.items.length ? 'Cart loaded.' : 'Your cart is empty.');
  } catch (error) {
    content.innerHTML = '<div class="state-message error">Unable to load cart.</div>';
    setStatus(status, 'error', errorText(error));
    return;
  }

  content.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button || busy) return;

    const action = button.dataset.action;
    if (action === 'clear' && !globalThis.confirm('Clear all items from your cart?')) return;

    setBusy(true);
    try {
      let result;
      if (action === 'update') {
        const input = Array.from(content.querySelectorAll('[data-quantity]'))
          .find((field) => field.dataset.quantity === button.dataset.code);
        const quantity = Number(input && input.value);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
          throw new Error('Quantity must be between 1 and 1000');
        }
        result = await updateCartItem(button.dataset.code, quantity);
      } else if (action === 'remove') {
        result = await removeCartItem(button.dataset.code);
      } else if (action === 'clear') {
        result = await clearCart();
      }

      cart = result.cart || cart;
      render();
      setStatus(status, 'success', action === 'clear' ? 'Cart cleared.' : 'Cart updated.');
    } catch (error) {
      setStatus(status, 'error', errorText(error));
    } finally {
      setBusy(false);
    }
  });
}

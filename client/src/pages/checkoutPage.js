import { clearCheckoutKey, ensureCheckoutKey } from '../checkoutKey.js';
import { getCart } from '../services/cart.js';
import { createOrder } from '../services/orders.js';
import { getUser } from '../session.js';
import { escapeHtml, formatPrice, safeImageUrl, setStatus } from '../ui.js';

const validate = (values) => {
  if (!values.address_line_1 || values.address_line_1.trim().length > 200) return 'Address line 1 is required (max 200 characters)';
  if (!values.city || values.city.trim().length > 100) return 'City is required (max 100 characters)';
  if (!values.state || values.state.trim().length > 100) return 'State is required (max 100 characters)';
  if (!/^[0-9]{6}$/.test(String(values.pincode || '').trim())) return 'Pincode must be 6 digits';
  if ((values.address_line_2 || '').length > 200) return 'Address line 2 is too long';
  if ((values.area || '').length > 100) return 'Area is too long';
  if ((values.nation || '').length > 100) return 'Country is too long';
  if ((values.full_name || '').length > 100) return 'Full name is too long';
  if ((values.mobile_no || '').length > 20) return 'Mobile number is too long';
  return '';
};

export async function renderCheckoutPage(root, { navigate }) {
  const user = getUser() || {};
  const address = user.address || {};
  const idempotencyKey = ensureCheckoutKey(user._id);

  root.innerHTML = `
    <section class="card checkout-card">
      <h1>Checkout</h1>
      <p class="muted">Review your order, confirm shipping details, then place your order. Payment is completed after order creation.</p>
      <div class="status-message info" role="status" aria-live="polite">Loading cart...</div>
      <div class="checkout-content"></div>
    </section>
  `;

  const status = root.querySelector('.status-message');
  const content = root.querySelector('.checkout-content');
  let cart = { items: [], totalAmount: 0 };
  let busy = false;

  const cartIssues = () => (cart.items || []).filter((item) => {
    const p = item.product || {};
    const stock = Number(p.stock) || 0;
    return !p.product_code || stock <= 0 || Number(item.quantity) > stock;
  });

  const notifyCartChanged = () => {
    if (globalThis.window) globalThis.window.dispatchEvent(new CustomEvent('cartly:cart-changed'));
  };

  const render = () => {
    if (!cart.items.length) {
      content.innerHTML = `
        <div class="state-message info">Your cart is empty. Add products before placing an order.</div>
        <div class="actions"><a class="button" href="#/products">Browse products</a></div>
      `;
      return;
    }

    const issues = cartIssues();
    content.innerHTML = `
      <div class="checkout-grid">
        <form class="checkout-form" novalidate>
          <h2>Shipping details</h2>
          <label>Full name
            <input name="full_name" value="${escapeHtml(address.full_name || user.full_name || '')}" maxlength="100" autocomplete="name" />
          </label>
          <label>Mobile number
            <input name="mobile_no" value="${escapeHtml(address.mobile_no || user.mobile_no || '')}" maxlength="20" autocomplete="tel" />
          </label>
          <label>Address line 1
            <input name="address_line_1" value="${escapeHtml(address.address_line_1 || '')}" maxlength="200" required autocomplete="address-line1" />
          </label>
          <label>Address line 2
            <input name="address_line_2" value="${escapeHtml(address.address_line_2 || '')}" maxlength="200" autocomplete="address-line2" />
          </label>
          <label>Area
            <input name="area" value="${escapeHtml(address.area || '')}" maxlength="100" />
          </label>
          <label>City
            <input name="city" value="${escapeHtml(address.city || '')}" maxlength="100" required autocomplete="address-level2" />
          </label>
          <label>State
            <input name="state" value="${escapeHtml(address.state || '')}" maxlength="100" required autocomplete="address-level1" />
          </label>
          <label>Pincode
            <input name="pincode" inputmode="numeric" value="${escapeHtml(address.pincode || '')}" maxlength="6" required autocomplete="postal-code" />
          </label>
          <label>Country
            <input name="nation" value="${escapeHtml(address.nation || 'India')}" maxlength="100" autocomplete="country-name" />
          </label>
          <p class="muted small-note">Final prices, totals, and stock are confirmed by the server when you place the order.</p>
          <button type="submit" class="button" ${issues.length ? 'disabled' : ''}>Place order</button>
        </form>
        <aside class="order-summary">
          <h2>Order review</h2>
          ${cart.items.map((item) => {
            const product = item.product || {};
            const image = safeImageUrl((product.images || [])[0]);
            const stock = Number(product.stock) || 0;
            const unavailable = stock <= 0 || Number(item.quantity) > stock;
            return `
              <div class="summary-item">
                ${image ? `<img class="summary-thumb" src="${escapeHtml(image)}" alt="${escapeHtml(product.name || 'Product')}" loading="lazy" />` : '<div class="summary-thumb placeholder">No image</div>'}
                <div class="summary-item-main">
                  <div class="summary-row">
                    <span>${escapeHtml(product.name || 'Product')} x ${Number(item.quantity)}</span>
                    <strong>${formatPrice(Number(item.price) * Number(item.quantity))}</strong>
                  </div>
                  <p class="muted small-note">${formatPrice(item.price)} each</p>
                  ${unavailable ? `<p class="field-error">${stock <= 0 ? 'Out of stock.' : `Only ${stock} available.`} Update cart before placing order.</p>` : ''}
                </div>
              </div>
            `;
          }).join('')}
          <div class="summary-row total"><span>Total (server-calculated)</span><strong>${formatPrice(cart.totalAmount)}</strong></div>
          <p class="muted small-note">No additional charges are added by this checkout step.</p>
          ${issues.length ? '<div class="state-message error" role="alert">Some items are unavailable or exceed stock. Please update your cart.</div>' : ''}
          <div class="actions"><a class="button secondary small" href="#/cart">Back to cart</a></div>
        </aside>
      </div>
    `;
  };

  const load = async () => {
    const result = await getCart();
    cart = result.cart || { items: [], totalAmount: 0 };
    render();
    return cart;
  };

  try {
    await load();
    setStatus(status, 'info', cart.items.length ? 'Review your address and place the order.' : 'Your cart is empty.');
    notifyCartChanged();
  } catch (error) {
    content.innerHTML = '<div class="state-message error" role="alert">Unable to load checkout.</div>';
    setStatus(status, 'error', error && error.message ? error.message : 'Unable to load checkout');
    return;
  }

  content.addEventListener('submit', async (event) => {
    const form = event.target.closest('.checkout-form');
    if (!form || busy) return;
    event.preventDefault();

    const values = Object.fromEntries(new FormData(form).entries());
    const validationError = validate(values);
    if (validationError) {
      setStatus(status, 'error', validationError);
      return;
    }

    busy = true;
    form.querySelectorAll('input, button').forEach((field) => { field.disabled = true; });
    const button = form.querySelector('button[type="submit"]');
    if (button) button.textContent = 'Placing order...';
    setStatus(status, 'info', 'Placing your order...');

    try {
      const latest = await load();
      if (!latest.items.length) {
        clearCheckoutKey(user._id);
        setStatus(status, 'error', 'Your cart is empty. Add products before placing an order.');
        return;
      }
      if (cartIssues().length) {
        setStatus(status, 'error', 'Some cart items are unavailable or exceed stock. Update your cart and try again.');
        return;
      }

      const result = await createOrder({
        full_name: values.full_name.trim(),
        mobile_no: values.mobile_no.trim(),
        address_line_1: values.address_line_1.trim(),
        address_line_2: values.address_line_2.trim(),
        area: values.area.trim(),
        city: values.city.trim(),
        state: values.state.trim(),
        pincode: Number(String(values.pincode).trim()),
        nation: (values.nation || 'India').trim() || 'India'
      }, idempotencyKey);

      clearCheckoutKey(user._id);
      notifyCartChanged();
      setStatus(status, 'success', 'Order created successfully. Redirecting to order details...');
      navigate(`/order/${encodeURIComponent(result.order._id)}?created=1`);
    } catch (error) {
      const msg = error && error.message ? error.message : 'Unable to place order';
      if (/cart is empty/i.test(msg)) {
        clearCheckoutKey(user._id);
        notifyCartChanged();
      }
      if (/insufficient stock|product not found|cart is empty/i.test(msg)) {
        try { await load(); } catch (_) { /* ignore */ }
      }
      setStatus(status, 'error', msg);
      busy = false;
      const currentForm = content.querySelector('.checkout-form');
      if (currentForm) {
        currentForm.querySelectorAll('input, button').forEach((field) => { field.disabled = false; });
        const btn = currentForm.querySelector('button[type="submit"]');
        if (btn) btn.textContent = 'Place order';
        if (cartIssues().length && btn) btn.disabled = true;
      }
    }
  });
}

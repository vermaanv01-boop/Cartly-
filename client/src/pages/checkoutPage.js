import { clearCheckoutKey, ensureCheckoutKey } from '../checkoutKey.js';
import { getCart } from '../services/cart.js';
import { createOrder } from '../services/orders.js';
import { getUser } from '../session.js';
import { escapeHtml, formatPrice, setStatus } from '../ui.js';

const validate = (values) => {
  if (!values.address_line_1 || values.address_line_1.length > 200) return 'Address line 1 is required (max 200 characters)';
  if (!values.city || values.city.length > 100) return 'City is required (max 100 characters)';
  if (!values.state || values.state.length > 100) return 'State is required (max 100 characters)';
  if (!/^[0-9]{6}$/.test(values.pincode || '')) return 'Pincode must be 6 digits';
  if ((values.address_line_2 || '').length > 200) return 'Address line 2 is too long';
  if ((values.area || '').length > 100) return 'Area is too long';
  if ((values.nation || '').length > 100) return 'Country is too long';
  return '';
};

export async function renderCheckoutPage(root, { navigate }) {
  const user = getUser() || {};
  const address = user.address || {};
  const idempotencyKey = ensureCheckoutKey(user._id);

  root.innerHTML = `
    <section class="card checkout-card">
      <h1>Checkout</h1>
      <div class="status-message info" role="status" aria-live="polite">Loading cart…</div>
      <div class="checkout-content"></div>
    </section>
  `;

  const status = root.querySelector('.status-message');
  const content = root.querySelector('.checkout-content');
  let cart = { items: [], totalAmount: 0 };
  let busy = false;

  const render = () => {
    if (!cart.items.length) {
      content.innerHTML = `
        <div class="state-message info">Your cart is empty. Add products before placing an order.</div>
        <div class="actions"><a class="button" href="#/products">Browse products</a></div>
      `;
      return;
    }

    content.innerHTML = `
      <div class="checkout-grid">
        <form class="checkout-form" novalidate>
          <label>
            Full name
            <input name="full_name" value="${escapeHtml(address.full_name || user.full_name || '')}" maxlength="100" />
          </label>
          <label>
            Mobile number
            <input name="mobile_no" value="${escapeHtml(address.mobile_no || user.mobile_no || '')}" maxlength="20" />
          </label>
          <label>
            Address line 1
            <input name="address_line_1" value="${escapeHtml(address.address_line_1 || '')}" maxlength="200" required />
          </label>
          <label>
            Address line 2
            <input name="address_line_2" value="${escapeHtml(address.address_line_2 || '')}" maxlength="200" />
          </label>
          <label>
            Area
            <input name="area" value="${escapeHtml(address.area || '')}" maxlength="100" />
          </label>
          <label>
            City
            <input name="city" value="${escapeHtml(address.city || '')}" maxlength="100" required />
          </label>
          <label>
            State
            <input name="state" value="${escapeHtml(address.state || '')}" maxlength="100" required />
          </label>
          <label>
            Pincode
            <input name="pincode" inputmode="numeric" value="${escapeHtml(address.pincode || '')}" maxlength="6" required />
          </label>
          <label>
            Country
            <input name="nation" value="${escapeHtml(address.nation || 'India')}" maxlength="100" />
          </label>
          <button type="submit" class="button">Place order</button>
        </form>
        <aside class="order-summary">
          <h2>Order summary</h2>
          ${cart.items.map((item) => {
            const product = item.product || {};
            return `
              <div class="summary-row">
                <span>${escapeHtml(product.name || 'Product')} × ${Number(item.quantity)}</span>
                <strong>${formatPrice(Number(item.price) * Number(item.quantity))}</strong>
              </div>
            `;
          }).join('')}
          <div class="summary-row total"><span>Total</span><strong>${formatPrice(cart.totalAmount)}</strong></div>
          <p class="muted">Prices are confirmed by the server when the order is placed.</p>
        </aside>
      </div>
    `;
  };

  try {
    const result = await getCart();
    cart = result.cart || cart;
    render();
    setStatus(status, 'info', cart.items.length ? 'Review your address and place the order.' : 'Your cart is empty.');
  } catch (error) {
    content.innerHTML = '<div class="state-message error">Unable to load checkout.</div>';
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
    form.querySelectorAll('input, button').forEach((field) => {
      field.disabled = true;
    });
    const button = form.querySelector('button[type="submit"]');
    button.textContent = 'Placing order…';
    setStatus(status, 'info', 'Placing your order…');

    try {
      const result = await createOrder({
        full_name: values.full_name,
        mobile_no: values.mobile_no,
        address_line_1: values.address_line_1,
        address_line_2: values.address_line_2,
        area: values.area,
        city: values.city,
        state: values.state,
        pincode: Number(values.pincode),
        nation: values.nation || 'India'
      }, idempotencyKey);

      clearCheckoutKey(user._id);
      setStatus(status, 'success', result.message || 'Order placed.');
      navigate(`/order/${encodeURIComponent(result.order._id)}`);
    } catch (error) {
      if (error && /cart is empty/i.test(error.message)) clearCheckoutKey(user._id);
      setStatus(status, 'error', error && error.message ? error.message : 'Unable to place order');
      busy = false;
      form.querySelectorAll('input, button').forEach((field) => {
        field.disabled = false;
      });
      button.textContent = 'Place order';
    }
  });
}

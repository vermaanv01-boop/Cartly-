import { createPaymentPanel } from '../components/paymentPanel.js';
import { getToken } from '../session.js';

export function renderPaymentPage(root, { params = {}, navigate } = {}) {
  root.innerHTML = `
    <section class="card payment-card">
      <h1>Pay for an order</h1>
      <p class="muted">Enter an unpaid Cartly order id. Payment is confirmed only after backend verification.</p>
      <div id="payment-panel"></div>
      <p class="muted">You can also review and pay from <a href="#/orders">your orders</a>.</p>
    </section>
  `;

  const panel = root.querySelector('#payment-panel');
  createPaymentPanel(panel, {
    token: getToken(),
    orderId: params.orderId || '',
    onAuthError: () => {
      const next = params.orderId ? `/pay?orderId=${encodeURIComponent(params.orderId)}` : '/pay';
      if (navigate) navigate(`/login?next=${encodeURIComponent(next)}`);
    }
  });
}

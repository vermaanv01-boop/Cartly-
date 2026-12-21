import { createPaymentPanel } from '../components/paymentPanel.js';
import { getToken } from '../session.js';

export function renderPaymentPage(root) {
  root.innerHTML = `
    <section class="card payment-card">
      <h1>Pay for an order</h1>
      <p class="muted">Enter an unpaid Cartly order id. Razorpay Test Mode keys are loaded from the backend.</p>
      <div id="payment-panel"></div>
    </section>
  `;

  const panel = root.querySelector('#payment-panel');
  createPaymentPanel(panel, { token: getToken() });
}

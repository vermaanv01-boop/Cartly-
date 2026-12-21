import { createPaymentPanel } from '../components/paymentPanel.js';
import { cancelOrder, getOrder } from '../services/orders.js';
import { getPaymentStatus } from '../services/payment.js';
import { getToken } from '../session.js';
import { escapeHtml, formatDate, formatPrice, setStatus } from '../ui.js';

const addressText = (address = {}) => [
  address.address_line_1,
  address.address_line_2,
  address.area,
  address.city,
  address.state,
  address.pincode,
  address.nation
].filter(Boolean).map(escapeHtml).join(', ');

export async function renderOrderPage(root, { params }) {
  const orderId = params.id;

  root.innerHTML = `
    <section class="card order-detail">
      <div class="status-message info" role="status" aria-live="polite">Loading order…</div>
      <div class="order-detail-content"></div>
    </section>
  `;

  const status = root.querySelector('.status-message');
  const content = root.querySelector('.order-detail-content');
  let cancelBusy = false;

  if (!orderId) {
    setStatus(status, 'error', 'Missing order id');
    return;
  }

  const load = async () => {
    setStatus(status, 'info', 'Loading order…');
    content.innerHTML = '<div class="state-message info">Loading order…</div>';

    try {
      const [orderResult, paymentResult] = await Promise.all([getOrder(orderId), getPaymentStatus(orderId)]);
      const order = orderResult.order;
      const paymentStatus = paymentResult.paymentStatus;
      const canCancel = ['Pending', 'Confirmed'].includes(order.status) && paymentStatus === 'Unpaid';
      const canPay = ['Pending', 'Confirmed'].includes(order.status) && paymentStatus === 'Unpaid';
      const latestPayment = Array.isArray(paymentResult.payments) ? paymentResult.payments[0] : null;

      content.innerHTML = `
        <div class="order-heading">
          <div>
            <p class="product-code">Order ${escapeHtml(order._id)}</p>
            <h1>${escapeHtml(order.status)}</h1>
            <p class="muted">Placed ${formatDate(order.placedAt || order.createdAt)}</p>
          </div>
          <div class="order-badges">
            <span class="pill ${order.status === 'Cancelled' ? 'error' : 'success'}">${escapeHtml(order.status)}</span>
            <span class="pill ${paymentStatus === 'Paid' ? 'success' : 'info'}">Payment: ${escapeHtml(paymentStatus)}</span>
          </div>
        </div>
        <div class="order-sections">
          <section>
            <h2>Items</h2>
            <div class="order-items">
              ${order.items.map((item) => `
                <div class="summary-row">
                  <span>${escapeHtml(item.name)} (${escapeHtml(item.product_code)}) × ${Number(item.quantity)}</span>
                  <strong>${formatPrice(item.lineTotal)}</strong>
                </div>
              `).join('')}
              <div class="summary-row total"><span>Total</span><strong>${formatPrice(order.totalAmount)}</strong></div>
            </div>
          </section>
          <section>
            <h2>Shipping address</h2>
            <p>${addressText(order.shippingAddress)}</p>
          </section>
          <section>
            <h2>Payment</h2>
            <p class="muted">Server-reported status: <strong>${escapeHtml(paymentStatus)}</strong></p>
            ${latestPayment ? `<p class="muted">Latest attempt: ${escapeHtml(latestPayment.status || 'unknown')}</p>` : '<p class="muted">No payment attempts yet.</p>'}
            ${canPay ? '<div id="order-payment-panel"></div>' : ''}
            ${canCancel ? '<button type="button" class="button secondary" data-action="cancel">Cancel order</button>' : ''}
          </section>
        </div>
      `;

      setStatus(status, 'success', 'Order loaded.');

      const panel = content.querySelector('#order-payment-panel');
      if (panel) {
        createPaymentPanel(panel, {
          token: getToken(),
          orderId: order._id,
          onSettled: load
        });
      }

      const cancelButton = content.querySelector('[data-action="cancel"]');
      if (cancelButton) {
        cancelButton.addEventListener('click', async () => {
          if (cancelBusy) return;
          if (!globalThis.confirm('Cancel this order?')) return;
          cancelBusy = true;
          cancelButton.disabled = true;
          cancelButton.textContent = 'Cancelling…';
          setStatus(status, 'info', 'Cancelling order…');

          try {
            const result = await cancelOrder(order._id, 'Cancelled by customer');
            setStatus(status, 'success', result.message || 'Order cancelled.');
            await load();
          } catch (error) {
            setStatus(status, 'error', error && error.message ? error.message : 'Unable to cancel order');
            cancelBusy = false;
            cancelButton.disabled = false;
            cancelButton.textContent = 'Cancel order';
          }
        });
      }
    } catch (error) {
      content.innerHTML = '<div class="state-message error">Unable to load order.</div>';
      setStatus(status, 'error', error && error.message ? error.message : 'Unable to load order');
    }
  };

  await load();
}

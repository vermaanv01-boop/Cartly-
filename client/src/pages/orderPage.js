import { createPaymentPanel } from '../components/paymentPanel.js';
import { cancelOrder, getOrder } from '../services/orders.js';
import { getPaymentStatus } from '../services/payment.js';
import { getToken } from '../session.js';
import { escapeHtml, formatDate, formatPrice, setStatus } from '../ui.js';

const addressText = (address = {}) => [
  address.full_name,
  address.mobile_no,
  address.address_line_1,
  address.address_line_2,
  address.area,
  address.city,
  address.state,
  address.pincode,
  address.nation
].filter(Boolean).map(escapeHtml).join(', ');

const paymentPillClass = (status) => {
  if (status === 'Paid' || status === 'Refunded') return 'success';
  if (status === 'Unpaid' || status === 'RefundPending') return 'warning';
  return 'error';
};

const paymentMessage = (order, paymentStatus) => {
  if (paymentStatus === 'RefundPending') return 'Refund is pending confirmation from the payment provider. The order will only be marked refunded after backend confirmation.';
  if (paymentStatus === 'RefundRequired') return 'This order requires refund handling. No refund has been confirmed as completed.';
  if (paymentStatus === 'Refunded') return 'Refund was confirmed by the backend/payment provider.';
  if (paymentStatus === 'Paid') return 'Payment confirmed by the backend.';
  if (order.status === 'Cancelled') return 'This order is cancelled and unpaid.';
  return 'Payment is not completed. You can pay from this page when eligible.';
};

export async function renderOrderPage(root, { params }) {
  const orderId = params.id;
  const justCreated = params.created === '1';

  root.innerHTML = `
    <section class="card order-detail">
      <div class="status-message info" role="status" aria-live="polite">Loading order...</div>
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
    setStatus(status, 'info', 'Loading order...');
    content.innerHTML = '<div class="state-message info">Loading order...</div>';

    try {
      const [orderResult, paymentResult] = await Promise.all([getOrder(orderId), getPaymentStatus(orderId, getToken())]);
      const order = orderResult.order;
      const paymentStatus = paymentResult.paymentStatus || order.paymentStatus || 'Unpaid';
      const canCancel = ['Pending', 'Confirmed'].includes(order.status) && paymentStatus === 'Unpaid';
      const canPay = ['Pending', 'Confirmed'].includes(order.status) && paymentStatus === 'Unpaid';
      const latestPayment = Array.isArray(paymentResult.payments) ? paymentResult.payments[0] : null;
      const items = Array.isArray(order.items) ? order.items : [];

      content.innerHTML = `
        <div class="order-heading">
          <div>
            <p class="product-code">Order ${escapeHtml(order._id)}</p>
            <h1>Order details</h1>
            <p class="muted">Placed ${formatDate(order.placedAt || order.createdAt)}</p>
            ${justCreated ? '<p class="state-message success">Order created successfully. It is not marked paid until payment is confirmed.</p>' : ''}
          </div>
          <div class="order-badges">
            <span class="pill ${order.status === 'Cancelled' ? 'error' : 'success'}">Order: ${escapeHtml(order.status)}</span>
            <span class="pill ${paymentPillClass(paymentStatus)}">Payment: ${escapeHtml(paymentStatus)}</span>
          </div>
        </div>

        <div class="order-sections">
          <section>
            <h2>Items</h2>
            <div class="order-items">
              ${items.map((item) => `
                <div class="summary-row order-item-row">
                  <span>${escapeHtml(item.name || 'Item')} (${escapeHtml(item.product_code || '-')}) x ${Number(item.quantity || 0)}</span>
                  <strong>${formatPrice(item.lineTotal)}</strong>
                </div>
              `).join('') || '<p class="muted">No items found.</p>'}
              <div class="summary-row"><span>Items subtotal</span><strong>${formatPrice(order.totalAmount)}</strong></div>
              <div class="summary-row"><span>Other charges</span><strong>${formatPrice(0)}</strong></div>
              <div class="summary-row total"><span>Total</span><strong>${formatPrice(order.totalAmount)}</strong></div>
            </div>
          </section>

          <section>
            <h2>Shipping details</h2>
            <p>${addressText(order.shippingAddress) || '<span class="muted">No shipping details available.</span>'}</p>
            ${order.cancellationRequested ? '<p class="state-message warning">Cancellation/refund has been requested. Final status depends on backend confirmation.</p>' : ''}
            ${order.cancellationReason ? `<p class="muted">Cancellation reason: ${escapeHtml(order.cancellationReason)}</p>` : ''}
          </section>

          <section>
            <h2>Payment</h2>
            <p class="muted">Server-reported status: <strong>${escapeHtml(paymentStatus)}</strong></p>
            <p class="muted">${escapeHtml(paymentMessage(order, paymentStatus))}</p>
            ${latestPayment ? `<p class="muted">Latest attempt: ${escapeHtml(latestPayment.status || 'unknown')}</p>` : '<p class="muted">No payment attempts yet.</p>'}
            ${canPay ? '<div id="order-payment-panel"></div>' : ''}
            ${canCancel ? '<button type="button" class="button secondary" data-action="cancel">Cancel order</button>' : ''}
            ${!canCancel && ['Paid', 'RefundPending', 'RefundRequired', 'Refunded'].includes(paymentStatus) ? '<p class="muted small-note">Cancellation/refund actions for paid orders are controlled by backend rules.</p>' : ''}
          </section>
        </div>
        <div class="actions"><a class="button secondary" href="#/orders">Back to orders</a></div>
      `;

      setStatus(status, 'success', justCreated ? 'Order created. Payment is still unpaid until confirmed.' : 'Order loaded.');

      const panel = content.querySelector('#order-payment-panel');
      if (panel) {
        createPaymentPanel(panel, { token: getToken(), orderId: order._id, onSettled: load });
      }

      const cancelButton = content.querySelector('[data-action="cancel"]');
      if (cancelButton) {
        cancelButton.addEventListener('click', async () => {
          if (cancelBusy) return;
          if (!globalThis.confirm('Cancel this order?')) return;
          cancelBusy = true;
          cancelButton.disabled = true;
          cancelButton.textContent = 'Cancelling...';
          setStatus(status, 'info', 'Cancelling order...');

          try {
            const result = await cancelOrder(order._id, 'Cancelled by customer');
            setStatus(status, 'success', result.message || 'Order cancelled.');
            await load();
          } catch (error) {
            setStatus(status, 'error', error && error.message ? error.message : 'Unable to cancel order');
            await load();
          }
        });
      }
    } catch (error) {
      const message = error && error.status === 403 ? 'You do not have access to this order.' : (error && error.message ? error.message : 'Unable to load order');
      content.innerHTML = `<div class="state-message error" role="alert">${escapeHtml(message)}</div><div class="actions"><a class="button secondary" href="#/orders">Back to orders</a></div>`;
      setStatus(status, 'error', message);
    }
  };

  await load();
}

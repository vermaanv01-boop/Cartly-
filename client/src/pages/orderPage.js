import { createPaymentPanel } from '../components/paymentPanel.js';
import { cancelOrder, getOrder } from '../services/orders.js';
import { getPaymentStatus } from '../services/payment.js';
import { getToken, getUser } from '../session.js';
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

const orderPillClass = (status) => {
  if (status === 'Cancelled') return 'error';
  if (status === 'Delivered') return 'success';
  return 'info';
};

const paymentMessage = (order, paymentStatus) => {
  if (paymentStatus === 'RefundPending') return 'Refund/cancellation has been requested and is pending backend confirmation. Do not assume the refund is completed yet.';
  if (paymentStatus === 'RefundRequired') return 'Refund is required but not confirmed as completed. Manual/admin reconciliation may be needed. Do not retry blindly.';
  if (paymentStatus === 'Refunded') return 'Refund was confirmed by the backend/payment provider.';
  if (paymentStatus === 'Paid') return 'Payment was confirmed by the backend.';
  if (order.status === 'Cancelled') return 'This order is cancelled and no payment is confirmed as captured.';
  return 'Payment is not completed. You can pay from this page when eligible.';
};

export async function renderOrderPage(root, { params, navigate }) {
  const orderId = params.id;
  const justCreated = params.created === '1';

  root.innerHTML = `
    <section class="card order-detail">
      <div class="page-header">
        <div></div>
        <div class="actions">
          <button type="button" class="button secondary small" data-action="refresh">Refresh status</button>
        </div>
      </div>
      <div class="status-message info" role="status" aria-live="polite">Loading order...</div>
      <div class="order-detail-content"></div>
    </section>
  `;

  const status = root.querySelector('.status-message');
  const content = root.querySelector('.order-detail-content');
  const refreshBtn = root.querySelector('[data-action="refresh"]');
  let cancelBusy = false;
  let loadSeq = 0;

  if (!orderId) {
    setStatus(status, 'error', 'Missing order id');
    return;
  }

  const load = async ({ silent = false } = {}) => {
    const seq = ++loadSeq;
    if (!silent) {
      setStatus(status, 'info', 'Loading order...');
      content.innerHTML = '<div class="state-message info">Loading order...</div>';
    }
    refreshBtn.disabled = true;

    try {
      const [orderResult, paymentResult] = await Promise.all([getOrder(orderId), getPaymentStatus(orderId, getToken())]);
      if (seq !== loadSeq) return;
      const order = orderResult.order;
      const paymentStatus = paymentResult.paymentStatus || order.paymentStatus || 'Unpaid';
      const orderStatus = order.status || 'Pending';
      const currentUser = getUser() || {};
      const isAdmin = currentUser.role === 'admin';
      const canPay = ['Pending', 'Confirmed'].includes(orderStatus) && paymentStatus === 'Unpaid';
      const canCancelUnpaid = ['Pending', 'Confirmed'].includes(orderStatus) && paymentStatus === 'Unpaid' && !order.cancellationRequested;
      const canAdminCancelPaid = isAdmin && ['Pending', 'Confirmed'].includes(orderStatus) && ['Paid', 'RefundRequired'].includes(paymentStatus) && !order.cancellationRequested;
      const paidNeedsSupport = !isAdmin && ['Pending', 'Confirmed'].includes(orderStatus) && ['Paid', 'RefundRequired'].includes(paymentStatus) && !order.cancellationRequested;
      const latestPayment = Array.isArray(paymentResult.payments) ? paymentResult.payments[0] : null;
      const items = Array.isArray(order.items) ? order.items : [];

      content.innerHTML = `
        <div class="order-heading">
          <div>
            <p class="product-code">Order ${escapeHtml(order._id)}</p>
            <h1>Order details</h1>
            <p class="muted">Placed ${formatDate(order.placedAt || order.createdAt)}</p>
            ${order.cancelledAt ? `<p class="muted">Cancelled at ${formatDate(order.cancelledAt)}</p>` : ''}
            ${justCreated ? '<p class="state-message success">Order created successfully. It is not marked paid until payment is confirmed by the backend.</p>' : ''}
          </div>
          <div class="order-badges">
            <span class="pill ${orderPillClass(orderStatus)}">Order: ${escapeHtml(orderStatus)}</span>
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
            ${order.cancellationRequested ? '<p class="state-message warning">Cancellation/refund requested. Final order and payment status depend on backend confirmation.</p>' : ''}
            ${order.cancellationReason ? `<p class="muted">Cancellation reason: ${escapeHtml(order.cancellationReason)}</p>` : ''}
            ${orderStatus === 'Cancelled' ? '<p class="muted">This order is cancelled. Item and payment details remain available for your records.</p>' : ''}
          </section>

          <section>
            <h2>Payment & cancellation</h2>
            <p class="muted">Server-reported order status: <strong>${escapeHtml(orderStatus)}</strong></p>
            <p class="muted">Server-reported payment status: <strong>${escapeHtml(paymentStatus)}</strong></p>
            <p class="muted">${escapeHtml(paymentMessage(order, paymentStatus))}</p>
            ${latestPayment ? `<p class="muted">Latest payment attempt: ${escapeHtml(latestPayment.status || 'unknown')}${latestPayment.refundStatus && latestPayment.refundStatus !== 'none' ? ` (refund: ${escapeHtml(latestPayment.refundStatus)})` : ''}${latestPayment.failureReason ? ` - ${escapeHtml(latestPayment.failureReason)}` : ''}${latestPayment.refundFailureReason ? ` - ${escapeHtml(latestPayment.refundFailureReason)}` : ''}</p>` : '<p class="muted">No payment attempts recorded.</p>'}
            ${(paymentStatus === 'RefundPending' || order.cancellationRequested) ? '<p class="muted small-note">You can refresh this page later. The UI will only show Refunded after backend confirmation.</p>' : ''}
            ${paymentStatus === 'RefundRequired' ? '<p class="muted small-note">RefundRequired means refund handling is unresolved. Do not submit repeated refund requests from this page.</p>' : ''}

            ${canPay ? '<div id="order-payment-panel"></div>' : ''}

            ${canCancelUnpaid ? '<button type="button" class="button secondary" data-action="cancel-unpaid">Cancel order</button>' : ''}
            ${canAdminCancelPaid ? `
              <div class="state-message warning">Admin action: this uses the backend cancellation/refund workflow. Refund completion depends on backend/provider confirmation.</div>
              <button type="button" class="button secondary" data-action="cancel-paid">Cancel paid order (admin refund workflow)</button>
            ` : ''}
            ${paidNeedsSupport ? '<p class="muted small-note">This paid order cannot be cancelled from the customer app. Contact support/admin for cancellation/refund assistance.</p>' : ''}
            ${!canCancelUnpaid && !canAdminCancelPaid && (paymentStatus === 'RefundPending' || order.cancellationRequested) ? '<p class="muted small-note">Cancellation/refund request already submitted. Please wait for backend confirmation.</p>' : ''}
            ${!canCancelUnpaid && ['Shipped', 'Delivered'].includes(orderStatus) ? '<p class="muted small-note">This order can no longer be cancelled from the app.</p>' : ''}
            ${paymentStatus === 'Refunded' ? '<p class="muted small-note">Refund confirmed. No further action is needed.</p>' : ''}
          </section>
        </div>
        <div class="actions"><a class="button secondary" href="#/orders">Back to orders</a></div>
      `;

      setStatus(status, 'success', justCreated ? 'Order created. Payment is still unpaid until confirmed.' : 'Order loaded.');

      const panel = content.querySelector('#order-payment-panel');
      if (panel) {
        createPaymentPanel(panel, { token: getToken(), orderId: order._id, onSettled: () => load({ silent: true }) });
      }

      const bindCancel = (selector, confirmText, reason, pendingLabel) => {
        const btn = content.querySelector(selector);
        if (!btn) return;
        btn.addEventListener('click', async () => {
          if (cancelBusy) return;
          if (!globalThis.confirm(confirmText)) return;
          cancelBusy = true;
          btn.disabled = true;
          btn.textContent = pendingLabel;
          setStatus(status, 'info', 'Submitting cancellation request...');
          try {
            const result = await cancelOrder(order._id, reason);
            setStatus(status, 'success', result && result.message ? result.message : 'Cancellation request submitted.');
            await load({ silent: false });
          } catch (error) {
            const message = error && error.status === 401
              ? 'Your session expired. Please sign in again.'
              : (error && error.message ? error.message : 'Unable to cancel order');
            setStatus(status, 'error', message);
            if (error && error.status === 401) {
              navigate(`/login?next=${encodeURIComponent(`/order/${orderId}`)}`);
              return;
            }
            await load({ silent: false });
          } finally {
            cancelBusy = false;
          }
        });
      };

      bindCancel('[data-action="cancel-unpaid"]', 'Cancel this unpaid order?', 'Cancelled by customer', 'Cancelling...');
      bindCancel('[data-action="cancel-paid"]', 'Cancel this paid order and start the backend refund workflow? Refund completion depends on backend confirmation.', 'Cancelled by admin', 'Submitting...');
    } catch (error) {
      const message = error && error.status === 403
        ? 'You do not have access to this order.'
        : error && error.status === 401
          ? 'Your session expired. Please sign in again.'
          : (error && error.message ? error.message : 'Unable to load order');
      content.innerHTML = `<div class="state-message error" role="alert">${escapeHtml(message)}</div><div class="actions"><a class="button secondary" href="#/orders">Back to orders</a></div>`;
      setStatus(status, 'error', message);
      if (error && error.status === 401) navigate(`/login?next=${encodeURIComponent(`/order/${orderId}`)}`);
    } finally {
      refreshBtn.disabled = false;
    }
  };

  refreshBtn.addEventListener('click', () => { if (!cancelBusy) load({ silent: false }); });
  await load();
}

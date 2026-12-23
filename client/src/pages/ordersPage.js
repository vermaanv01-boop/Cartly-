import { getOrders } from '../services/orders.js';
import { escapeHtml, formatDate, formatPrice, setStatus } from '../ui.js';

const orderStatuses = ['', 'Pending', 'Confirmed', 'Shipped', 'Delivered', 'Cancelled'];
const paymentStatuses = ['', 'Unpaid', 'Paid', 'RefundPending', 'Refunded', 'RefundRequired'];

const toQuery = (values) => {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') params.set(key, String(value));
  });
  return params.toString();
};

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

export async function renderOrdersPage(root, { params, navigate }) {
  const state = { ...params };
  root.innerHTML = `
    <section class="card">
      <div class="page-header">
        <div>
          <h1>Orders</h1>
          <p class="muted">Track order progress and payment status separately. Statuses shown are from the server.</p>
        </div>
        <div class="actions"><button type="button" class="button secondary small" data-action="refresh">Refresh</button></div>
      </div>
      <form class="filter-form orders-filter" novalidate>
        <label>
          Order status
          <select name="status">
            ${orderStatuses.map((value) => `<option value="${value}"${state.status === value ? ' selected' : ''}>${value || 'All order statuses'}</option>`).join('')}
          </select>
        </label>
        <label>
          Payment status
          <select name="paymentStatus">
            ${paymentStatuses.map((value) => `<option value="${value}"${state.paymentStatus === value ? ' selected' : ''}>${value || 'All payment statuses'}</option>`).join('')}
          </select>
        </label>
        <div class="actions"><button type="submit" class="button">Apply</button></div>
      </form>
      <div class="status-message info" role="status" aria-live="polite">Loading orders...</div>
      <div class="orders-content"></div>
      <div class="pagination"></div>
    </section>
  `;

  const form = root.querySelector('form');
  const status = root.querySelector('.status-message');
  const content = root.querySelector('.orders-content');
  const pagination = root.querySelector('.pagination');
  const refreshBtn = root.querySelector('[data-action="refresh"]');

  const load = async () => {
    setStatus(status, 'info', 'Loading orders...');
    content.innerHTML = '<div class="state-message info">Loading orders...</div>';
    pagination.innerHTML = '';

    try {
      const data = await getOrders(state);
      const orders = Array.isArray(data.orders) ? data.orders : [];
      const pageInfo = data.pagination || { page: 1, pages: 1, total: orders.length };

      if (!orders.length) {
        content.innerHTML = `
          <div class="state-message info">No orders found for the selected filters.</div>
          <div class="actions"><a class="button" href="#/products">Start shopping</a></div>
        `;
      } else {
        content.innerHTML = `
          <div class="order-list">
            ${orders.map((order) => {
              const items = Array.isArray(order.items) ? order.items : [];
              const count = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
              const summary = items.slice(0, 2).map((item) => `${item.name || 'Item'} x ${Number(item.quantity) || 0}`).join(', ');
              const paymentStatus = order.paymentStatus || 'Unpaid';
              const orderStatus = order.status || 'Pending';
              return `
              <article class="order-row">
                <div>
                  <h3><a href="#/order/${encodeURIComponent(order._id)}">Order ${escapeHtml(order._id)}</a></h3>
                  <p class="muted">Placed ${formatDate(order.placedAt || order.createdAt)}</p>
                  <p class="muted small-note">${count} item${count === 1 ? '' : 's'}${summary ? `: ${escapeHtml(summary)}${items.length > 2 ? '...' : ''}` : ''}</p>
                  ${order.cancellationRequested ? '<p class="small-note warning-text">Cancellation/refund requested; awaiting backend confirmation.</p>' : ''}
                </div>
                <span class="pill ${orderPillClass(orderStatus)}">Order: ${escapeHtml(orderStatus)}</span>
                <span class="pill ${paymentPillClass(paymentStatus)}">Payment: ${escapeHtml(paymentStatus)}</span>
                <strong>${formatPrice(order.totalAmount)}</strong>
                <a class="button small" href="#/order/${encodeURIComponent(order._id)}">View details</a>
              </article>
            `;
            }).join('')}
          </div>
        `;
      }

      setStatus(status, 'success', `${pageInfo.total} order${pageInfo.total === 1 ? '' : 's'} found.`);
      pagination.innerHTML = `
        <div class="pagination-info">Page ${pageInfo.page} of ${Math.max(1, pageInfo.pages || 1)}</div>
        <div class="actions">
          <button type="button" class="button secondary small" data-page="${pageInfo.page - 1}"${pageInfo.page <= 1 ? ' disabled' : ''}>Previous</button>
          <button type="button" class="button secondary small" data-page="${pageInfo.page + 1}"${pageInfo.pages && pageInfo.page >= pageInfo.pages ? ' disabled' : ''}>Next</button>
        </div>
      `;
      state.page = String(pageInfo.page);
    } catch (error) {
      const message = error && error.status === 401 ? 'Your session expired. Please sign in again.' : (error && error.message ? error.message : 'Unable to load orders');
      content.innerHTML = `<div class="state-message error" role="alert">${escapeHtml(message)}</div>`;
      setStatus(status, 'error', message);
      if (error && error.status === 401) navigate(`/login?next=${encodeURIComponent('/orders')}`);
    }
  };

  const goWithState = () => {
    const query = toQuery(state);
    navigate(`/orders${query ? `?${query}` : ''}`);
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    Object.assign(state, Object.fromEntries(new FormData(form).entries()));
    state.page = '1';
    goWithState();
  });

  pagination.addEventListener('click', (event) => {
    const button = event.target.closest('[data-page]');
    if (!button || button.disabled) return;
    state.page = button.dataset.page;
    goWithState();
  });

  refreshBtn.addEventListener('click', () => { load(); });

  await load();
}

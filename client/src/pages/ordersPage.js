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

export async function renderOrdersPage(root, { params, navigate }) {
  const state = { ...params };
  root.innerHTML = `
    <section class="card">
      <div class="page-header">
        <div>
          <h1>Orders</h1>
          <p class="muted">Track your orders, payment status, and details.</p>
        </div>
      </div>
      <form class="filter-form orders-filter" novalidate>
        <label>
          Order status
          <select name="status">
            ${orderStatuses.map((value) => `<option value="${value}"${state.status === value ? ' selected' : ''}>${value || 'All statuses'}</option>`).join('')}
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
          <div class="state-message info">No orders found.</div>
          <div class="actions"><a class="button" href="#/products">Start shopping</a></div>
        `;
      } else {
        content.innerHTML = `
          <div class="order-list">
            ${orders.map((order) => {
              const items = Array.isArray(order.items) ? order.items : [];
              const count = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
              const summary = items.slice(0, 2).map((item) => `${item.name || 'Item'} x ${Number(item.quantity) || 0}`).join(', ');
              return `
              <article class="order-row">
                <div>
                  <h3><a href="#/order/${encodeURIComponent(order._id)}">Order ${escapeHtml(order._id)}</a></h3>
                  <p class="muted">Placed ${formatDate(order.placedAt || order.createdAt)}</p>
                  <p class="muted small-note">${count} item${count === 1 ? '' : 's'}${summary ? `: ${escapeHtml(summary)}${items.length > 2 ? '...' : ''}` : ''}</p>
                </div>
                <span class="pill ${order.status === 'Cancelled' ? 'error' : 'success'}">${escapeHtml(order.status)}</span>
                <span class="pill ${order.paymentStatus === 'Paid' ? 'success' : order.paymentStatus === 'Unpaid' ? 'warning' : 'error'}">Payment: ${escapeHtml(order.paymentStatus)}</span>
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
      content.innerHTML = '<div class="state-message error" role="alert">Unable to load orders.</div>';
      setStatus(status, 'error', error && error.message ? error.message : 'Unable to load orders');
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

  await load();
}

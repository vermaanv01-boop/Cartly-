import { apiRequest } from './api.js';

const toQuery = (values = {}) => {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') params.set(key, String(value));
  });
  const query = params.toString();
  return query ? `?${query}` : '';
};

export function getOrders(query = {}) {
  return apiRequest(`/order${toQuery(query)}`);
}

export function getOrder(orderId) {
  return apiRequest(`/order/${encodeURIComponent(orderId)}`);
}

export function createOrder(shippingAddress, idempotencyKey) {
  return apiRequest('/order/create', {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ shippingAddress })
  });
}

export function cancelOrder(orderId, reason) {
  return apiRequest(`/order/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify(reason ? { reason } : {})
  });
}

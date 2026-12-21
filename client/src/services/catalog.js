import { apiRequest } from './api.js';

const toQuery = (values) => {
  const params = new URLSearchParams();
  Object.entries(values || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      params.set(key, String(value));
    }
  });
  const query = params.toString();
  return query ? `?${query}` : '';
};

export function getProducts(query = {}) {
  return apiRequest(`/product${toQuery(query)}`);
}

export function getProductByCode(productCode) {
  return apiRequest(`/product/find/${encodeURIComponent(productCode)}`);
}

export function getRelatedProducts(productCode, limit = 8) {
  return apiRequest(`/product/${encodeURIComponent(productCode)}/related${toQuery({ limit })}`);
}

export function getCategories() {
  return apiRequest('/category');
}

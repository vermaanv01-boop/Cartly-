import { apiRequest } from './api.js';

export function getWishlist() {
  return apiRequest('/wishlist');
}

export function addToWishlist(productCode) {
  return apiRequest('/wishlist/add', {
    method: 'POST',
    body: JSON.stringify({ product_code: productCode })
  });
}

export function removeFromWishlist(productId) {
  return apiRequest(`/wishlist/remove/${encodeURIComponent(productId)}`, { method: 'DELETE' });
}

export function clearWishlist() {
  return apiRequest('/wishlist/clear', { method: 'DELETE' });
}

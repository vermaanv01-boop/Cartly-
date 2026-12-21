import { apiRequest } from './api.js';

export function getCart() {
  return apiRequest('/cart');
}

export function addToCart(productCode, quantity = 1) {
  return apiRequest('/cart/add', {
    method: 'POST',
    body: JSON.stringify({ product_code: productCode, quantity })
  });
}

export function updateCartItem(productCode, quantity) {
  return apiRequest('/cart/update', {
    method: 'PUT',
    body: JSON.stringify({ product_code: productCode, quantity })
  });
}

export function removeCartItem(productCode) {
  return apiRequest('/cart/remove', {
    method: 'DELETE',
    body: JSON.stringify({ product_code: productCode })
  });
}

export function clearCart() {
  return apiRequest('/cart/clear', { method: 'DELETE' });
}

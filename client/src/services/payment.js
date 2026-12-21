import { apiRequest } from './api.js';

const CHECKOUT_SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';
let scriptPromise = null;

export function loadRazorpayCheckout() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Razorpay checkout requires a browser'));
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = CHECKOUT_SCRIPT_URL;
      script.async = true;
      script.onload = () => resolve(window.Razorpay);
      script.onerror = () => {
        scriptPromise = null;
        reject(new Error('Unable to load Razorpay checkout'));
      };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

export function createPaymentOrder(orderId, token, idempotencyKey) {
  return apiRequest('/payment/create', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
    },
    body: JSON.stringify({ orderId })
  });
}

export function verifyPayment(details, token) {
  return apiRequest('/payment/verify', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(details)
  });
}

export function getPaymentStatus(orderId, token) {
  return apiRequest(`/payment/order/${encodeURIComponent(orderId)}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
}

export function formatAmount(amountPaise, currency) {
  const amount = (Number(amountPaise) || 0) / 100;
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency || 'INR' }).format(amount);
}

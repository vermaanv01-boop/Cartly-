import { createPaymentPanel } from './components/paymentPanel.js';

document.addEventListener('DOMContentLoaded', () => {
  const app = document.getElementById('app');
  if (app) {
    app.dataset.ready = 'true';
  }

  const paymentRoot = document.getElementById('payment-panel');
  if (paymentRoot) {
    createPaymentPanel(paymentRoot, {
      token: localStorage.getItem('cartlyToken') || window.CARTLY_AUTH_TOKEN || ''
    });
  }
});

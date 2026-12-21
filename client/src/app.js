import { createPaymentPanel } from './components/paymentPanel.js';
import { TOKEN_STORAGE_KEY } from './config.js';

document.addEventListener('DOMContentLoaded', () => {
  const app = document.getElementById('app');
  if (app) {
    app.dataset.ready = 'true';
  }

  const paymentRoot = document.getElementById('payment-panel');
  if (paymentRoot) {
    createPaymentPanel(paymentRoot, {
      token: localStorage.getItem(TOKEN_STORAGE_KEY) || window.CARTLY_AUTH_TOKEN || ''
    });
  }
});

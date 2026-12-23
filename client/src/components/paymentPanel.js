import {
  createPaymentOrder,
  verifyPayment,
  getPaymentStatus,
  loadRazorpayCheckout,
  formatAmount
} from '../services/payment.js';
import { clearPaymentKey, ensurePaymentKey } from '../paymentKey.js';
import { getUser } from '../session.js';

export function createPaymentPanel(root, options = {}) {
  const state = {
    busy: false,
    settled: false,
    checkoutOpen: false,
    token: options.token || '',
    orderId: options.orderId || '',
    idempotencyKey: options.idempotencyKey || null
  };

  root.innerHTML = `
    <form class="payment-form" novalidate>
      <label class="${state.orderId ? 'hidden' : ''}">
        Cartly order id
        <input type="text" name="orderId" placeholder="Order id" autocomplete="off" required />
      </label>
      <label class="${state.token ? 'hidden' : ''}">
        JWT access token
        <input type="password" name="token" placeholder="Bearer token" autocomplete="off" required />
      </label>
      <div class="actions">
        <button type="submit" class="pay-button">Pay Now</button>
        <button type="button" class="button secondary small" data-action="refresh-status">Refresh payment status</button>
      </div>
    </form>
    <div class="status-message info" role="status" aria-live="polite">Ready to pay. You will only see success after backend confirmation.</div>
  `;

  const form = root.querySelector('form');
  const orderInput = root.querySelector('[name="orderId"]');
  const tokenInput = root.querySelector('[name="token"]');
  const button = root.querySelector('.pay-button');
  const refreshButton = root.querySelector('[data-action="refresh-status"]');
  const status = root.querySelector('.status-message');
  tokenInput.value = state.token;
  orderInput.value = state.orderId;

  const setStatus = (kind, text) => {
    status.className = `status-message ${kind}`;
    status.textContent = text;
  };

  const setBusy = (busy) => {
    state.busy = busy;
    button.disabled = busy;
    refreshButton.disabled = busy;
    orderInput.disabled = busy;
    tokenInput.disabled = busy;
    button.textContent = busy ? 'Processing...' : 'Pay Now';
  };

  const currentOrderId = () => orderInput.value.trim();
  const currentToken = () => tokenInput.value.trim();
  const userId = () => (getUser() || {})._id || 'anon';

  const getIdempotencyKey = (orderId) => {
    if (state.idempotencyKey) return state.idempotencyKey;
    return ensurePaymentKey(orderId, userId());
  };

  const resetIdempotencyKey = (orderId) => {
    clearPaymentKey(orderId, userId());
    state.idempotencyKey = null;
  };

  const refreshStatus = async (kind = 'info') => {
    const orderId = currentOrderId();
    const token = currentToken();
    if (!orderId || !token) {
      setStatus('error', 'Sign in and provide an order id to check payment status.');
      return null;
    }
    try {
      const result = await getPaymentStatus(orderId, token);
      const paymentStatus = result.paymentStatus || 'Unknown';
      const latest = Array.isArray(result.payments) ? result.payments[0] : null;
      const detail = latest && latest.failureReason ? ` Last attempt: ${latest.failureReason}` : '';
      const prefix = paymentStatus === 'Paid' ? 'Payment confirmed by backend.' : 'Latest backend payment status:';
      setStatus(paymentStatus === 'Paid' ? 'success' : kind, `${prefix} ${paymentStatus}.${detail}`);
      if (paymentStatus === 'Paid' || paymentStatus === 'Refunded' || paymentStatus === 'RefundPending' || paymentStatus === 'RefundRequired') {
        resetIdempotencyKey(orderId);
      }
      if (options.onSettled) await options.onSettled(result);
      return result;
    } catch (error) {
      const msg = error && error.message ? error.message : 'Unable to refresh payment status';
      setStatus('error', `Unable to refresh payment status: ${msg}`);
      if (error && error.status === 401 && options.onAuthError) options.onAuthError(error);
      return null;
    }
  };

  refreshButton.addEventListener('click', async () => {
    if (state.busy || state.checkoutOpen) return;
    setStatus('info', 'Checking latest payment status...');
    await refreshStatus('info');
  });

  const openCheckout = async (checkout, orderId, token) => {
    const Razorpay = await loadRazorpayCheckout();
    return new Promise((resolve) => {
      let handled = false;
      const finish = async (fn) => {
        if (handled) return;
        handled = true;
        state.checkoutOpen = false;
        try { await fn(); } finally { resolve(); }
      };

      const rzp = new Razorpay({
        key: checkout.keyId,
        amount: checkout.amount,
        currency: checkout.currency,
        name: 'Cartly',
        description: `Order ${checkout.orderId}`,
        order_id: checkout.razorpayOrderId,
        retry: { enabled: false },
        modal: {
          escape: true,
          ondismiss: async () => {
            await finish(async () => {
              setBusy(false);
              setStatus('info', 'Checkout closed. Checking latest payment status. If you completed payment, do not pay again until status is confirmed.');
              await refreshStatus('info');
            });
          }
        },
        handler: async (response) => {
          await finish(async () => {
            setBusy(true);
            setStatus('info', 'Verifying payment with Cartly backend...');
            try {
              await verifyPayment({
                orderId: checkout.orderId,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                signature: response.razorpay_signature
              }, token);
              resetIdempotencyKey(orderId);
              setStatus('success', 'Payment verified. Refreshing confirmed status...');
              await refreshStatus('success');
            } catch (error) {
              const msg = error && error.message ? error.message : 'Payment could not be verified';
              setStatus('error', `Payment verification is not confirmed: ${msg}. Check payment status before retrying.`);
              await refreshStatus('error');
              if (error && error.status === 401 && options.onAuthError) options.onAuthError(error);
            } finally {
              setBusy(false);
            }
          });
        }
      });

      rzp.on('payment.failed', async (response) => {
        await finish(async () => {
          setBusy(false);
          const detail = response && response.error && response.error.description;
          setStatus('error', detail ? `Payment failed: ${detail}. Checking latest status...` : 'Payment failed. Checking latest status...');
          await refreshStatus('error');
        });
      });

      state.checkoutOpen = true;
      rzp.open();
    });
  };

  const startPayment = async () => {
    if (state.busy || state.checkoutOpen) return;
    const orderId = currentOrderId();
    const token = currentToken();
    if (!orderId || !token) {
      setStatus('error', 'Sign in and provide an order id to continue.');
      return;
    }

    state.settled = false;
    setBusy(true);
    setStatus('info', 'Creating secure payment order...');

    try {
      const idempotencyKey = getIdempotencyKey(orderId);
      let checkout;
      try {
        checkout = await createPaymentOrder(orderId, token, idempotencyKey);
      } catch (error) {
        const msg = error && error.message ? error.message : '';
        if (/Previous payment attempt failed; retry with a new idempotency key/i.test(msg)) {
          resetIdempotencyKey(orderId);
          const freshKey = getIdempotencyKey(orderId);
          checkout = await createPaymentOrder(orderId, token, freshKey);
        } else {
          throw error;
        }
      }

      if (checkout && checkout.idempotencyKey) state.idempotencyKey = checkout.idempotencyKey;
      if (!checkout || !checkout.razorpayOrderId || !checkout.keyId) {
        throw new Error('Payment order response was incomplete. Check payment status before retrying.');
      }
      setStatus('info', `Order amount: ${formatAmount(checkout.amount, checkout.currency)}. Opening Razorpay checkout...`);
      await openCheckout(checkout, orderId, token);
    } catch (error) {
      state.checkoutOpen = false;
      setBusy(false);
      const msg = error && error.message ? error.message : 'Unable to start payment';
      const uncertain = /ambiguous|in progress|check payment status|network|failed to fetch/i.test(msg);
      setStatus('error', uncertain ? `${msg} Check payment status before retrying.` : msg);
      if (/already paid|refunded|successful payment/i.test(msg)) {
        resetIdempotencyKey(orderId);
        await refreshStatus('info');
      }
      if (error && error.status === 401 && options.onAuthError) options.onAuthError(error);
    }
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    await startPayment();
  });

  // Show current status when order is already known.
  if (state.orderId && state.token) {
    refreshStatus('info');
  }

  return { setStatus, setBusy, refreshStatus };
}

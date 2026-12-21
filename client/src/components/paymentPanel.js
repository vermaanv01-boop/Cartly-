import {
  createPaymentOrder,
  verifyPayment,
  getPaymentStatus,
  loadRazorpayCheckout,
  formatAmount
} from '../services/payment.js';

export function createPaymentPanel(root, options = {}) {
  const state = {
    busy: false,
    settled: false,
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
      <button type="submit" class="pay-button">Pay Now</button>
    </form>
    <div class="status-message info" role="status" aria-live="polite">Ready to pay.</div>
  `;

  const form = root.querySelector('form');
  const orderInput = root.querySelector('[name="orderId"]');
  const tokenInput = root.querySelector('[name="token"]');
  const button = root.querySelector('.pay-button');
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
    orderInput.disabled = busy;
    tokenInput.disabled = busy;
    button.textContent = busy ? 'Processing…' : 'Pay Now';
  };

  const refreshStatus = async (orderId, token, kind = 'info') => {
    try {
      const result = await getPaymentStatus(orderId, token);
      setStatus(result.paymentStatus === 'Paid' ? 'success' : kind, `Order payment status: ${result.paymentStatus}.`);
      if (options.onSettled) await options.onSettled(result);
      return result;
    } catch (error) {
      setStatus('error', `Unable to refresh payment status: ${error.message}`);
      return null;
    }
  };

  const onSubmit = async (event) => {
    event.preventDefault();
    if (state.busy) return;

    const orderId = orderInput.value.trim();
    const token = tokenInput.value.trim();
    if (!orderId || !token) {
      setStatus('error', 'Sign in and provide an order id to continue.');
      return;
    }

    state.settled = false;
    setBusy(true);
    setStatus('info', 'Creating secure payment order…');

    try {
      const checkout = await createPaymentOrder(orderId, token, state.idempotencyKey);
      state.idempotencyKey = checkout.idempotencyKey || state.idempotencyKey;
      setStatus('info', `Order amount: ${formatAmount(checkout.amount, checkout.currency)}. Opening Razorpay checkout…`);

      const Razorpay = await loadRazorpayCheckout();
      const rzp = new Razorpay({
        key_id: checkout.keyId,
        amount: checkout.amount,
        currency: checkout.currency,
        name: 'Cartly',
        description: `Order ${checkout.orderId}`,
        order_id: checkout.razorpayOrderId,
        theme: { color: '#0f766e' },
        handler: async (response) => {
          if (state.settled) return;
          state.settled = true;
          setBusy(true);
          setStatus('info', 'Verifying payment with Cartly…');
          try {
            await verifyPayment({
              orderId: checkout.orderId,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              signature: response.razorpay_signature
            }, token);
            state.idempotencyKey = null;
            await refreshStatus(checkout.orderId, token, 'success');
          } catch (error) {
            state.settled = false;
            setStatus('error', `Payment could not be verified: ${error.message}`);
          } finally {
            setBusy(false);
          }
        },
        modal: {
          ondismiss: async () => {
            if (state.settled) return;
            state.settled = true;
            setBusy(false);
            setStatus('info', 'Checkout dismissed. Refreshing payment status…');
            await refreshStatus(checkout.orderId, token);
            state.settled = false;
          }
        }
      });

      rzp.on('payment.failed', async (response) => {
        if (state.settled) return;
        state.settled = true;
        setBusy(false);
        const detail = response && response.error && response.error.description;
        setStatus('error', detail ? `Payment failed: ${detail}` : 'Payment failed. Refreshing status…');
        await refreshStatus(checkout.orderId, token);
        state.settled = false;
      });

      rzp.open();
    } catch (error) {
      state.settled = false;
      setBusy(false);
      setStatus('error', error.message || 'Unable to start payment');
    }
  };

  form.addEventListener('submit', onSubmit);
  return { setStatus, setBusy };
}

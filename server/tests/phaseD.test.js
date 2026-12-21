const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

let replset;
let app;
let User;
let Product;
let Cart;
let Order;
let Payment;
let WebhookEvent;
let razorpayUtils;
let gateway;
let eventSeq = 0;
let userSeq = 100;

const api = () => request(app);
const hmac = (payload, secret) => crypto.createHmac('sha256', secret).update(payload).digest('hex');
const signatureFor = (orderId, paymentId) => hmac(`${orderId}|${paymentId}`, process.env.RAZORPAY_KEY_SECRET);
const paymentIdFor = (orderId) => orderId.replace('order_rzp_', 'pay_');

function createGateway() {
  const state = {
    seq: 0,
    calls: { ordersCreate: [], paymentsFetch: [], refundsCreate: [], ordersAll: [], ordersEdit: [] },
    responses: new Map(),
    orders: [],
    refunds: [],
    failNextOrderCreate: null,
    refundTimeout: null,
    nextRefundStatus: 'pending'
  };
  return {
    state,
    orders: {
      create: async (options) => {
        state.calls.ordersCreate.push(options);
        if (state.failNextOrderCreate) {
          const error = state.failNextOrderCreate;
          state.failNextOrderCreate = null;
          throw error;
        }
        state.seq += 1;
        const id = `order_rzp_${state.seq}`;
        const paymentId = `pay_${state.seq}`;
        state.orders.push({ id, amount: options.amount, currency: options.currency, receipt: options.receipt, status: 'created' });
        state.responses.set(paymentId, {
          id: paymentId,
          status: 'captured',
          order_id: id,
          amount: options.amount,
          currency: options.currency,
          method: 'upi'
        });
        return { id, amount: options.amount, currency: options.currency, receipt: options.receipt };
      },
      all: async (options) => {
        state.calls.ordersAll.push(options);
        return {
          entity: 'collection',
          items: state.orders.filter((order) => !options.receipt || order.receipt === options.receipt)
        };
      },
      edit: async (id, options) => {
        state.calls.ordersEdit.push({ id, options });
        const order = state.orders.find((entry) => entry.id === id);
        if (order) order.notes = options.notes;
        return { id, notes: options.notes };
      }
    },
    payments: {
      fetch: async (paymentId) => {
        state.calls.paymentsFetch.push(paymentId);
        return state.responses.get(paymentId) || { id: paymentId, status: 'authorized', order_id: 'unknown', amount: 0, currency: 'INR' };
      }
    },
    refunds: {
      create: async (options) => {
        state.calls.refundsCreate.push(options);
        state.seq += 1;
        const payment = state.responses.get(options.payment_id);
        const record = {
          id: `rf_${state.seq}`,
          status: state.nextRefundStatus,
          payment_id: options.payment_id,
          amount: payment ? payment.amount : 0,
          receipt: options.receipt,
          notes: options.notes
        };
        state.refunds.push(record);
        if (state.refundTimeout) {
          const error = state.refundTimeout;
          state.refundTimeout = null;
          throw error;
        }
        return record;
      },
      all: async (options) => ({
        entity: 'collection',
        items: state.refunds.filter((refund) => !options.payment_id || refund.payment_id === options.payment_id)
      })
    }
  };
}

async function resetDb() {
  await mongoose.connection.db.dropDatabase();
  await Promise.all([
    User.syncIndexes(),
    Product.syncIndexes(),
    Cart.syncIndexes(),
    Order.syncIndexes(),
    Payment.syncIndexes(),
    WebhookEvent.syncIndexes()
  ]);
  gateway = createGateway();
  razorpayUtils.setClient(gateway);
  eventSeq = 0;
}

async function registerAndLogin(role = 'customer') {
  userSeq += 1;
  const user = {
    full_name: `Phase D User ${userSeq}`,
    email: `phased${userSeq}@example.com`,
    mobile_no: String(7000000000 + userSeq),
    password: 'Password123'
  };
  const registered = await api().post('/user/register').send(user);
  assert.equal(registered.status, 201, JSON.stringify(registered.body));
  if (role === 'admin') await User.updateOne({ email: user.email }, { $set: { role: 'admin' } });
  const logged = await api().post('/user/login').send({ email: user.email, password: user.password });
  assert.equal(logged.status, 200, JSON.stringify(logged.body));
  return { token: logged.body.token, user: await User.findOne({ email: user.email }), creds: user };
}

async function createOrder(buyer, admin, overrides = {}) {
  const productCode = `PD-${Math.random().toString(36).slice(2, 9)}`;
  const created = await api().post('/product/create-product').set('Authorization', `Bearer ${admin.token}`).send({
    product_code: productCode,
    name: 'Payment Test Product',
    price: overrides.price || 100,
    description: 'desc',
    stock: overrides.stock || 10,
    category: 'cat'
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const added = await api().post('/cart/add').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: productCode, quantity: overrides.quantity || 1 });
  assert.equal(added.status, 200, JSON.stringify(added.body));
  const ordered = await api().post('/order/create').set('Authorization', `Bearer ${buyer.token}`).send({
    shippingAddress: { address_line_1: '1 Test Street', city: 'Bengaluru', state: 'KA', pincode: 560001 }
  });
  assert.equal(ordered.status, 201, JSON.stringify(ordered.body));
  return { order: ordered.body.order, productCode };
}

async function createCheckout(token, orderId, extra = {}, headers = {}) {
  return api().post('/payment/create').set('Authorization', `Bearer ${token}`).set(headers).send({ orderId, ...extra });
}

async function verifyPayment(token, body, signature = signatureFor(body.razorpayOrderId, body.razorpayPaymentId)) {
  return api().post('/payment/verify').set('Authorization', `Bearer ${token}`).send({ ...body, signature });
}

function webhookEvent(name, entity) {
  eventSeq += 1;
  return { event: name, event_id: `evt_phased_${eventSeq}`, payload: { [name.split('.')[0]]: { entity } } };
}

async function sendWebhook(event, signature = hmac(JSON.stringify(event), process.env.RAZORPAY_WEBHOOK_SECRET)) {
  return api().post('/payment/webhook')
    .set('Content-Type', 'application/json')
    .set('x-razorpay-signature', signature)
    .send(JSON.stringify(event));
}

async function setupPaidOrder() {
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const created = await createOrder(buyer, admin);
  const checkout = await createCheckout(buyer.token, created.order._id);
  assert.equal(checkout.status, 201, JSON.stringify(checkout.body));
  const paymentId = paymentIdFor(checkout.body.razorpayOrderId);
  const verified = await verifyPayment(buyer.token, {
    orderId: String(created.order._id),
    razorpayOrderId: checkout.body.razorpayOrderId,
    razorpayPaymentId: paymentId
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  return { admin, buyer, order: created.order, productCode: created.productCode, checkout, paymentId };
}

function refundWebhookEvent(refundId, paymentId, amount = 10000, eventId) {
  eventSeq += 1;
  return {
    event: 'refund.processed',
    event_id: eventId || `evt_refund_${eventSeq}`,
    payload: { refund: { entity: { id: refundId, payment_id: paymentId, amount, status: 'processed' } } }
  };
}

function markGatewayRefundProcessed(refundId) {
  const refund = gateway.state.refunds.find((entry) => entry.id === refundId);
  assert.ok(refund, `refund ${refundId} not found in mock gateway`);
  refund.status = 'processed';
  return refund;
}

const capturedPayload = (orderId, paymentId, amount = 10000) => ({
  id: paymentId,
  order_id: orderId,
  amount,
  currency: 'INR',
  status: 'captured',
  method: 'upi'
});

const failedPayload = (orderId, paymentId) => ({
  id: paymentId,
  order_id: orderId,
  amount: 10000,
  currency: 'INR',
  status: 'failed',
  error_description: 'Insufficient funds'
});

test('setup: start replica set, configure mock Razorpay, connect app', async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.DB_URL = replset.getUri('cartly_phased_test');
  process.env.JWT_SECRET = 'test-secret-phased-1234567890';
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.NODE_ENV = 'test';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_mock_key';
  process.env.RAZORPAY_KEY_SECRET = 'mock_razorpay_secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'mock_webhook_secret';

  app = require('../server');
  const connectDB = require('../middleware/DB');
  await connectDB();
  User = require('../models/userModel');
  Product = require('../models/product');
  Cart = require('../models/cartModel');
  Order = require('../models/orderModel');
  Payment = require('../models/paymentModel');
  WebhookEvent = require('../models/webhookEventModel');
  razorpayUtils = require('../utils/razorpay');
  await resetDb();
});

test('CORS: preflight allows browser idempotency requests', async () => {
  const response = await api()
    .options('/payment/create')
    .set('Origin', 'http://localhost:5173')
    .set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', 'content-type,authorization,idempotency-key');

  assert.equal(response.status, 204);
  assert.match(String(response.headers['access-control-allow-headers'] || ''), /idempotency-key/i);
});

test('CREATE: auth, owner-only, server-derived amount, client manipulation and ineligible orders rejected', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const other = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);

  const anonymous = await api().post('/payment/create').send({ orderId: String(order._id) });
  assert.equal(anonymous.status, 401);

  const notOwner = await createCheckout(other.token, order._id);
  assert.equal(notOwner.status, 403);

  const manipulated = await createCheckout(buyer.token, order._id, { amount: 1, currency: 'USD', paymentStatus: 'Paid' });
  assert.equal(manipulated.status, 400);
  assert.match(manipulated.body.message, /Validation failed/);

  const created = await createCheckout(buyer.token, order._id);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.amount, 10000);
  assert.equal(created.body.currency, 'INR');
  assert.match(created.body.razorpayOrderId, /^order_rzp_/);
  assert.equal(created.body.keyId, process.env.RAZORPAY_KEY_ID);
  assert.ok(!JSON.stringify(created.body).includes(process.env.RAZORPAY_KEY_SECRET));
  assert.ok(!JSON.stringify(created.body).includes(process.env.RAZORPAY_WEBHOOK_SECRET));
  assert.equal(gateway.state.calls.ordersCreate[0].amount, 10000);

  const stored = await Payment.findOne({ razorpayOrderId: created.body.razorpayOrderId });
  assert.equal(String(stored.order), String(order._id));
  assert.equal(stored.status, 'created');

  const cancelled = await Order.findByIdAndUpdate(order._id, { status: 'Cancelled' });
  assert.ok(cancelled);
  const cancelledAttempt = await createCheckout(buyer.token, order._id);
  assert.equal(cancelledAttempt.status, 409);

  await Order.findByIdAndUpdate(order._id, { status: 'Delivered' });
  const deliveredAttempt = await createCheckout(buyer.token, order._id);
  assert.equal(deliveredAttempt.status, 409);
});

test('CREATE: fails safely when payment configuration is missing', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);
  const saved = process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_KEY_SECRET;
  try {
    const res = await createCheckout(buyer.token, order._id);
    assert.equal(res.status, 503);
    assert.match(res.body.message, /not configured/i);
    assert.equal(gateway.state.calls.ordersCreate.length, 0);
  } finally {
    process.env.RAZORPAY_KEY_SECRET = saved;
  }
});

test('CREATE: idempotent retries reuse a checkout and do not create duplicate attempts', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);

  const first = await createCheckout(buyer.token, order._id, { idempotencyKey: 'checkout-1' });
  const replay = await createCheckout(buyer.token, order._id, { idempotencyKey: 'checkout-1' });
  assert.equal(first.status, 201);
  assert.equal(replay.status, 200);
  assert.equal(first.body.razorpayOrderId, replay.body.razorpayOrderId);
  assert.equal(await Payment.countDocuments({ order: order._id }), 1);
  assert.equal(gateway.state.calls.ordersCreate.length, 1);

  const secondAttempt = await createCheckout(buyer.token, order._id, { idempotencyKey: 'checkout-2' });
  assert.equal(secondAttempt.status, 201);
  assert.notEqual(secondAttempt.body.razorpayOrderId, first.body.razorpayOrderId);
  assert.equal(await Payment.countDocuments({ order: order._id }), 2);
});

test('VERIFY: invalid signature, uncaptured gateway payment and rejected amount manipulation keep order unpaid', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);
  const checkout = await createCheckout(buyer.token, order._id);
  assert.equal(checkout.status, 201);

  const body = {
    orderId: String(order._id),
    razorpayOrderId: checkout.body.razorpayOrderId,
    razorpayPaymentId: paymentIdFor(checkout.body.razorpayOrderId)
  };

  const badSignature = await verifyPayment(buyer.token, body, 'bad-signature');
  assert.equal(badSignature.status, 400);
  assert.match(badSignature.body.message, /signature/i);
  assert.equal(gateway.state.calls.paymentsFetch.length, 0);

  const manipulated = await api().post('/payment/verify').set('Authorization', `Bearer ${buyer.token}`).send({ ...body, amount: 1, signature: signatureFor(body.razorpayOrderId, body.razorpayPaymentId) });
  assert.equal(manipulated.status, 400);

  gateway.state.responses.get(body.razorpayPaymentId).status = 'authorized';
  const uncaptured = await verifyPayment(buyer.token, body);
  assert.equal(uncaptured.status, 400);
  assert.match(uncaptured.body.message, /not been captured/i);

  const freshOrder = await Order.findById(order._id);
  assert.equal(freshOrder.paymentStatus, 'Unpaid');
  assert.equal((await Payment.findOne({ razorpayOrderId: body.razorpayOrderId })).status, 'created');
});

test('VERIFY: valid signature and captured gateway status mark order Paid; replay is idempotent', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);
  const checkout = await createCheckout(buyer.token, order._id);
  const body = {
    orderId: String(order._id),
    razorpayOrderId: checkout.body.razorpayOrderId,
    razorpayPaymentId: paymentIdFor(checkout.body.razorpayOrderId)
  };

  const verified = await verifyPayment(buyer.token, body);
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  assert.equal(verified.body.payment.paymentStatus, 'Paid');
  assert.equal(verified.body.payment.method, 'upi');
  assert.equal(gateway.state.calls.paymentsFetch.length, 1);
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Paid');
  assert.equal((await Payment.findOne({ razorpayOrderId: body.razorpayOrderId })).status, 'captured');

  const replay = await verifyPayment(buyer.token, body);
  assert.equal(replay.status, 200);
  assert.equal(gateway.state.calls.paymentsFetch.length, 1);
  assert.equal(await Payment.countDocuments({ order: order._id, status: 'captured' }), 1);
});

test('VERIFY: duplicate successful payment attempts are prevented after an order is already captured', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);

  const first = await createCheckout(buyer.token, order._id);
  const second = await createCheckout(buyer.token, order._id);
  assert.equal(second.status, 201, JSON.stringify(second.body));
  const firstBody = {
    orderId: String(order._id),
    razorpayOrderId: first.body.razorpayOrderId,
    razorpayPaymentId: paymentIdFor(first.body.razorpayOrderId)
  };
  assert.equal((await verifyPayment(buyer.token, firstBody)).status, 200);

  const secondBody = {
    orderId: String(order._id),
    razorpayOrderId: second.body.razorpayOrderId,
    razorpayPaymentId: paymentIdFor(second.body.razorpayOrderId)
  };
  const duplicate = await verifyPayment(buyer.token, secondBody);
  assert.equal(duplicate.status, 409);
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Paid');
  assert.equal(await Payment.countDocuments({ order: order._id, status: 'captured' }), 1);

  const newAttempt = await createCheckout(buyer.token, order._id);
  assert.equal(newAttempt.status, 409);
});

test('WEBHOOK: invalid and missing signatures are rejected without side effects', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);
  const checkout = await createCheckout(buyer.token, order._id);
  const event = webhookEvent('payment.captured', capturedPayload(checkout.body.razorpayOrderId, paymentIdFor(checkout.body.razorpayOrderId)));

  const invalid = await sendWebhook(event, 'not-the-signature');
  assert.equal(invalid.status, 401);
  const missing = await api().post('/payment/webhook').set('Content-Type', 'application/json').send(JSON.stringify(event));
  assert.equal(missing.status, 401);
  assert.equal(await WebhookEvent.countDocuments(), 0);
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Unpaid');
});

test('WEBHOOK: captured events are idempotent by event id and duplicate events do not double-capture', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);
  const checkout = await createCheckout(buyer.token, order._id);
  const paymentId = paymentIdFor(checkout.body.razorpayOrderId);
  const event = webhookEvent('payment.captured', capturedPayload(checkout.body.razorpayOrderId, paymentId));

  const first = await sendWebhook(event);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.idempotent, false);
  const duplicate = await sendWebhook(event);
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.duplicate, true);

  assert.equal((await Order.findById(order._id)).paymentStatus, 'Paid');
  assert.equal(await Payment.countDocuments({ order: order._id, status: 'captured' }), 1);
  assert.equal(await WebhookEvent.countDocuments(), 1);
  assert.equal(gateway.state.calls.paymentsFetch.length, 0);
});

test('WEBHOOK: failed events never mark an order Paid and retries do not deduct stock again', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order, productCode } = await createOrder(buyer, admin);
  const stockAfterOrder = (await Product.findOne({ product_code: productCode })).stock;
  const first = await createCheckout(buyer.token, order._id);
  const firstPaymentId = paymentIdFor(first.body.razorpayOrderId);

  const failed = await sendWebhook(webhookEvent('payment.failed', failedPayload(first.body.razorpayOrderId, firstPaymentId)));
  assert.equal(failed.status, 200);
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Unpaid');
  const failedPayment = await Payment.findOne({ razorpayOrderId: first.body.razorpayOrderId });
  assert.equal(failedPayment.status, 'failed');
  assert.match(failedPayment.failureReason, /Insufficient funds/);

  const retry = await createCheckout(buyer.token, order._id);
  assert.equal(retry.status, 201, JSON.stringify(retry.body));
  assert.notEqual(retry.body.razorpayOrderId, first.body.razorpayOrderId);
  assert.equal((await Product.findOne({ product_code: productCode })).stock, stockAfterOrder);
  assert.equal(await Order.countDocuments({ user: buyer.user._id }), 1);
  assert.equal(await Payment.countDocuments({ order: order._id, status: 'captured' }), 0);

  const captured = await sendWebhook(webhookEvent('payment.captured', capturedPayload(retry.body.razorpayOrderId, paymentIdFor(retry.body.razorpayOrderId))));
  assert.equal(captured.status, 200);
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Paid');
});

test('WEBHOOK: late failure after capture cannot overwrite a successful payment', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);
  const checkout = await createCheckout(buyer.token, order._id);
  const paymentId = paymentIdFor(checkout.body.razorpayOrderId);

  assert.equal((await sendWebhook(webhookEvent('payment.captured', capturedPayload(checkout.body.razorpayOrderId, paymentId)))).status, 200);
  const lateFailure = await sendWebhook(webhookEvent('payment.failed', failedPayload(checkout.body.razorpayOrderId, paymentId)));
  assert.equal(lateFailure.status, 200);
  assert.equal(lateFailure.body.ignored, true);

  const payment = await Payment.findOne({ razorpayOrderId: checkout.body.razorpayOrderId });
  assert.equal(payment.status, 'captured');
  assert.equal(payment.failureReason, null);
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Paid');
});

test('REFUND: customer forbidden, unpaid orders ineligible, admin refund stays pending until webhook', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);

  const customerAttempt = await api().post('/payment/refund').set('Authorization', `Bearer ${buyer.token}`).send({ orderId: String(order._id) });
  assert.equal(customerAttempt.status, 403);
  const unpaidRefund = await api().post('/payment/refund').set('Authorization', `Bearer ${admin.token}`).send({ orderId: String(order._id) });
  assert.equal(unpaidRefund.status, 409);

  const checkout = await createCheckout(buyer.token, order._id);
  const paymentId = paymentIdFor(checkout.body.razorpayOrderId);
  assert.equal((await sendWebhook(webhookEvent('payment.captured', capturedPayload(checkout.body.razorpayOrderId, paymentId)))).status, 200);

  const refund = await api().post('/payment/refund').set('Authorization', `Bearer ${admin.token}`).send({ orderId: String(order._id), reason: 'Customer request' });
  assert.equal(refund.status, 202, JSON.stringify(refund.body));
  assert.equal(refund.body.paymentStatus, 'RefundPending');
  assert.equal(refund.body.refund.status, 'pending');
  assert.match(refund.body.refund.id, /^rf_/);
  assert.equal(gateway.state.calls.refundsCreate.length, 1);

  const duplicate = await api().post('/payment/refund').set('Authorization', `Bearer ${admin.token}`).send({ orderId: String(order._id) });
  assert.equal(duplicate.status, 409);
  assert.equal((await Order.findById(order._id)).paymentStatus, 'RefundPending');
  assert.equal((await Payment.findOne({ order: order._id })).refundStatus, 'pending');
});

test('REFUND: processed webhook is idempotent, failed webhook allows a safe retry', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);
  const checkout = await createCheckout(buyer.token, order._id);
  const paymentId = paymentIdFor(checkout.body.razorpayOrderId);
  assert.equal((await sendWebhook(webhookEvent('payment.captured', capturedPayload(checkout.body.razorpayOrderId, paymentId)))).status, 200);

  const firstRefund = await api().post('/payment/refund').set('Authorization', `Bearer ${admin.token}`).send({ orderId: String(order._id) });
  assert.equal(firstRefund.status, 202);
  const refundId = firstRefund.body.refund.id;

  const refundFailed = await sendWebhook(webhookEvent('refund.failed', { id: refundId, payment_id: paymentId, status: 'failed', failure_reason: 'Gateway timeout' }));
  assert.equal(refundFailed.status, 200);
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Paid');
  assert.equal((await Payment.findOne({ order: order._id })).refundStatus, 'failed');

  const retryRefund = await api().post('/payment/refund').set('Authorization', `Bearer ${admin.token}`).send({ orderId: String(order._id) });
  assert.equal(retryRefund.status, 202);
  const retryRefundId = retryRefund.body.refund.id;
  assert.notEqual(retryRefundId, refundId);

  markGatewayRefundProcessed(retryRefundId);
  const processedEvent = refundWebhookEvent(retryRefundId, paymentId, 10000);
  const processed = await sendWebhook(processedEvent);
  assert.equal(processed.status, 200, JSON.stringify(processed.body));
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Refunded');
  assert.equal((await Payment.findOne({ order: order._id })).refundStatus, 'processed');
  assert.equal((await sendWebhook(processedEvent)).body.duplicate, true);
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Refunded');
});

test('STATUS: owner/admin can inspect attempts, other users cannot', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const other = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);
  const checkout = await createCheckout(buyer.token, order._id);

  const ownerView = await api().get(`/payment/order/${order._id}`).set('Authorization', `Bearer ${buyer.token}`);
  assert.equal(ownerView.status, 200);
  assert.equal(ownerView.body.paymentStatus, 'Unpaid');
  assert.equal(ownerView.body.payments.length, 1);
  assert.equal(ownerView.body.payments[0].razorpayOrderId, checkout.body.razorpayOrderId);

  const adminView = await api().get(`/payment/order/${order._id}`).set('Authorization', `Bearer ${admin.token}`);
  assert.equal(adminView.status, 200);
  const strangerView = await api().get(`/payment/order/${order._id}`).set('Authorization', `Bearer ${other.token}`);
  assert.equal(strangerView.status, 403);
});

test('REGRESSION: cart/order/inventory still work; cancelling an unpaid order restores stock once', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order, productCode } = await createOrder(buyer, admin);
  assert.equal(order.status, 'Pending');
  assert.equal(order.paymentStatus, 'Unpaid');
  assert.equal(order.totalAmount, 100);

  const product = await Product.findOne({ product_code: productCode });
  assert.equal(product.stock, 9);
  const checkout = await createCheckout(buyer.token, order._id);
  assert.equal(checkout.status, 201);
  assert.equal((await Product.findOne({ product_code: productCode })).stock, 9);

  const cancelled = await api().post(`/order/${order._id}/cancel`).set('Authorization', `Bearer ${buyer.token}`).send({});
  assert.equal(cancelled.status, 200);
  assert.equal((await Product.findOne({ product_code: productCode })).stock, 10);
  const afterCancel = await createCheckout(buyer.token, order._id);
  assert.equal(afterCancel.status, 409);

  const cart = await api().get('/cart').set('Authorization', `Bearer ${buyer.token}`);
  assert.equal(cart.status, 200);
  assert.deepEqual(cart.body.cart.items, []);
});

test('PHASE D.1 REFUND: concurrent requests reserve once and only one gateway refund is created', async () => {
  await resetDb();
  const { admin, order } = await setupPaidOrder();
  const sendRefund = () => api().post('/payment/refund')
    .set('Authorization', `Bearer ${admin.token}`)
    .send({ orderId: String(order._id) });
  const [first, second] = await Promise.all([sendRefund(), sendRefund()]);
  assert.deepEqual([first.status, second.status].sort((a, b) => a - b), [202, 409], JSON.stringify({ first: first.body, second: second.body }));
  assert.equal(gateway.state.calls.refundsCreate.length, 1);
  const payment = await Payment.findOne({ order: order._id, status: 'captured' });
  assert.ok(['pending', 'processed'].includes(payment.refundStatus));
  assert.equal(new Set(payment.refundAttempts.map((attempt) => attempt.requestId)).size, 1);
  assert.ok(payment.refundIdempotencyKey.length >= 10);
  assert.match(payment.refundIdempotencyKey, /^[A-Za-z0-9_-]+$/);
  assert.equal((await Order.findById(order._id)).paymentStatus, 'RefundPending');
});

test('PHASE D.1 REFUND: duplicate submissions do not call Razorpay twice', async () => {
  await resetDb();
  const { admin, order } = await setupPaidOrder();
  const first = await api().post('/payment/refund').set('Authorization', `Bearer ${admin.token}`).send({ orderId: String(order._id) });
  assert.equal(first.status, 202, JSON.stringify(first.body));
  const duplicate = await api().post('/payment/refund').set('Authorization', `Bearer ${admin.token}`).send({ orderId: String(order._id) });
  assert.equal(duplicate.status, 409);
  assert.equal(gateway.state.calls.refundsCreate.length, 1);
});

test('PHASE D.1 REFUND: ambiguous gateway timeout is reconciled without a blind retry', async () => {
  await resetDb();
  const { admin, order } = await setupPaidOrder();
  gateway.state.refundTimeout = Object.assign(new Error('gateway timeout'), { code: 'ETIMEDOUT' });
  const first = await api().post('/payment/refund').set('Authorization', `Bearer ${admin.token}`).send({ orderId: String(order._id) });
  assert.equal(first.status, 409);
  assert.match(first.body.message, /ambiguous/i);
  assert.equal(gateway.state.calls.refundsCreate.length, 1);

  const retry = await api().post('/payment/refund').set('Authorization', `Bearer ${admin.token}`).send({ orderId: String(order._id) });
  assert.equal(retry.status, 409);
  assert.equal(gateway.state.calls.refundsCreate.length, 1);

  const payment = await Payment.findOne({ order: order._id, status: 'captured' });
  assert.equal(payment.refundStatus, 'reserved');
  markGatewayRefundProcessed(gateway.state.refunds[0].id);
  const reconciled = await api().post('/payment/refund/reconcile').set('Authorization', `Bearer ${admin.token}`).send({ orderId: String(order._id) });
  assert.equal(reconciled.status, 200, JSON.stringify(reconciled.body));
  assert.equal(gateway.state.calls.refundsCreate.length, 1);
  assert.equal((await Payment.findOne({ order: order._id, status: 'captured' })).refundStatus, 'processed');
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Refunded');
});

test('PHASE D.1 CANCELLATION: paid order initiates a real refund and cancels only after confirmation', async () => {
  await resetDb();
  const { admin, order, productCode, paymentId } = await setupPaidOrder();
  const stockBeforeRefund = (await Product.findOne({ product_code: productCode })).stock;
  const cancelled = await api().post(`/order/${order._id}/cancel`).set('Authorization', `Bearer ${admin.token}`).send({ reason: 'Customer request' });
  assert.equal(cancelled.status, 202, JSON.stringify(cancelled.body));

  const pending = await Order.findById(order._id);
  assert.equal(pending.status, 'Pending');
  assert.equal(pending.paymentStatus, 'RefundPending');
  assert.equal(pending.cancellationRequested, true);
  assert.equal(pending.inventoryRestored, false);
  assert.equal((await Product.findOne({ product_code: productCode })).stock, stockBeforeRefund);
  assert.equal(gateway.state.calls.refundsCreate.length, 1);

  const refundId = gateway.state.refunds[0].id;
  markGatewayRefundProcessed(refundId);
  const processed = await sendWebhook(refundWebhookEvent(refundId, paymentId));
  assert.equal(processed.status, 200, JSON.stringify(processed.body));

  const settled = await Order.findById(order._id);
  assert.equal(settled.status, 'Cancelled');
  assert.equal(settled.paymentStatus, 'Refunded');
  assert.equal(settled.cancellationRequested, false);
  assert.equal(settled.inventoryRestored, true);
  assert.equal((await Product.findOne({ product_code: productCode })).stock, stockBeforeRefund + 1);

  await sendWebhook(refundWebhookEvent(refundId, paymentId));
  assert.equal((await Product.findOne({ product_code: productCode })).stock, stockBeforeRefund + 1);
});

test('PHASE D.1 CANCELLATION: orders with payment records cannot be deleted', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);
  const checkout = await createCheckout(buyer.token, order._id);
  assert.equal(checkout.status, 201);
  assert.equal((await api().post(`/order/${order._id}/cancel`).set('Authorization', `Bearer ${buyer.token}`).send({})).status, 200);
  const deleted = await api().delete(`/order/delete/${order._id}`).set('Authorization', `Bearer ${admin.token}`);
  assert.equal(deleted.status, 409);
  assert.equal(await Payment.countDocuments({ order: order._id }), 1);
  assert.ok(await Order.findById(order._id));
});

test('PHASE D.1 LATE CAPTURE: cancelled orders record the capture as refund-required', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order, productCode } = await createOrder(buyer, admin);
  const checkout = await createCheckout(buyer.token, order._id);
  const stockAfterOrder = (await Product.findOne({ product_code: productCode })).stock;
  assert.equal((await api().post(`/order/${order._id}/cancel`).set('Authorization', `Bearer ${buyer.token}`).send({})).status, 200);

  const paymentId = paymentIdFor(checkout.body.razorpayOrderId);
  const late = await sendWebhook(webhookEvent('payment.captured', capturedPayload(checkout.body.razorpayOrderId, paymentId)));
  assert.equal(late.status, 200, JSON.stringify(late.body));
  assert.equal(late.body.captureResolution, 'refund_required');

  const payment = await Payment.findOne({ razorpayOrderId: checkout.body.razorpayOrderId });
  assert.equal(payment.status, 'captured');
  assert.equal(payment.captureResolution, 'refund_required');
  const settled = await Order.findById(order._id);
  assert.equal(settled.status, 'Cancelled');
  assert.equal(settled.paymentStatus, 'RefundRequired');
  assert.equal(settled.inventoryRestored, true);

  const statusView = await api().get(`/payment/order/${order._id}`).set('Authorization', `Bearer ${admin.token}`);
  assert.equal(statusView.status, 200);
  assert.equal(statusView.body.payments[0].captureResolution, 'refund_required');

  const refund = await api().post('/payment/refund').set('Authorization', `Bearer ${admin.token}`).send({ orderId: String(order._id) });
  assert.equal(refund.status, 202, JSON.stringify(refund.body));
  const refundId = gateway.state.refunds[0].id;
  markGatewayRefundProcessed(refundId);
  assert.equal((await sendWebhook(refundWebhookEvent(refundId, paymentId))).status, 200);
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Refunded');
});

test('PHASE D.1 WEBHOOK RECOVERY: an abandoned processing lease is reclaimed and completed', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);
  const checkout = await createCheckout(buyer.token, order._id);
  const event = webhookEvent('payment.captured', capturedPayload(checkout.body.razorpayOrderId, paymentIdFor(checkout.body.razorpayOrderId)));
  await WebhookEvent.create({
    eventId: event.event_id,
    event: event.event,
    state: 'processing',
    attempts: 1,
    leaseOwner: 'crashed-worker',
    leaseExpiresAt: new Date(Date.now() - 1000),
    availableAt: new Date(Date.now() - 1000),
    history: [{ at: new Date(), action: 'claimed' }]
  });

  const recovered = await sendWebhook(event);
  assert.equal(recovered.status, 200, JSON.stringify(recovered.body));
  const stored = await WebhookEvent.findOne({ eventId: event.event_id });
  assert.equal(stored.state, 'processed');
  assert.equal(stored.attempts, 2);
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Paid');
});

test('PHASE D.1 WEBHOOK RECOVERY: duplicate workers cannot process the same event concurrently', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);
  const checkout = await createCheckout(buyer.token, order._id);
  const event = webhookEvent('payment.captured', capturedPayload(checkout.body.razorpayOrderId, paymentIdFor(checkout.body.razorpayOrderId)));
  await WebhookEvent.create({
    eventId: event.event_id,
    event: event.event,
    state: 'processing',
    attempts: 1,
    leaseOwner: 'live-worker',
    leaseExpiresAt: new Date(Date.now() + 60000),
    availableAt: new Date(),
    history: [{ at: new Date(), action: 'claimed' }]
  });

  const duplicate = await sendWebhook(event);
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.busy, true);
  assert.equal((await WebhookEvent.findOne({ eventId: event.event_id })).attempts, 1);
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Unpaid');
});

test('PHASE D.1 OUT-OF-ORDER: refund.processed before capture is preserved and applied on capture', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);
  const checkout = await createCheckout(buyer.token, order._id);
  const paymentId = paymentIdFor(checkout.body.razorpayOrderId);
  const gatewayRefund = await gateway.refunds.create({ payment_id: paymentId, receipt: 'rfd_out_of_order', notes: {} });
  markGatewayRefundProcessed(gatewayRefund.id);

  const earlyRefund = await sendWebhook(refundWebhookEvent(gatewayRefund.id, paymentId));
  assert.equal(earlyRefund.status, 200, JSON.stringify(earlyRefund.body));
  assert.equal(earlyRefund.body.pending, true);
  let payment = await Payment.findOne({ razorpayOrderId: checkout.body.razorpayOrderId });
  assert.equal(payment.status, 'created');
  assert.equal(payment.pendingRefundObservation.refundId, gatewayRefund.id);

  const captured = await sendWebhook(webhookEvent('payment.captured', capturedPayload(checkout.body.razorpayOrderId, paymentId)));
  assert.equal(captured.status, 200, JSON.stringify(captured.body));
  assert.equal(captured.body.reconciliationApplied, true);
  payment = await Payment.findOne({ razorpayOrderId: checkout.body.razorpayOrderId });
  assert.equal(payment.status, 'captured');
  assert.equal(payment.refundStatus, 'processed');
  assert.equal((await Order.findById(order._id)).paymentStatus, 'Refunded');
});

test('PHASE D.1 CONCURRENT CREATE: same idempotency key creates one Razorpay order', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order } = await createOrder(buyer, admin);
  const headers = { 'Idempotency-Key': 'concurrent-checkout-key' };
  const [first, second] = await Promise.all([
    createCheckout(buyer.token, order._id, {}, headers),
    createCheckout(buyer.token, order._id, {}, headers)
  ]);
  const statuses = [first.status, second.status].sort((a, b) => a - b);
  assert.ok(
    (statuses[0] === 200 && statuses[1] === 201) ||
    (statuses[0] === 201 && statuses[1] === 201) ||
    (statuses[0] === 201 && statuses[1] === 409),
    JSON.stringify({ first: first.body, second: second.body })
  );
  assert.equal(gateway.state.calls.ordersCreate.length, 1);
  assert.equal(await Payment.countDocuments({ order: order._id }), 1);
  const successful = [first, second].find((response) => response.status === 200 || response.status === 201);
  assert.equal(successful.body.razorpayOrderId, gateway.state.orders[0].id);
});

test('PHASE D.1 CREATE RETRY: a failed gateway attempt can be retried without changing stock', async () => {
  await resetDb();
  const admin = await registerAndLogin('admin');
  const buyer = await registerAndLogin('customer');
  const { order, productCode } = await createOrder(buyer, admin);
  const stockAfterOrder = (await Product.findOne({ product_code: productCode })).stock;
  gateway.state.failNextOrderCreate = Object.assign(new Error('invalid gateway order request'), { statusCode: 400 });

  const failed = await createCheckout(buyer.token, order._id, {}, { 'Idempotency-Key': 'failed-attempt-key' });
  assert.equal(failed.status, 400);
  assert.equal((await Payment.findOne({ requestIdempotencyKey: 'failed-attempt-key' })).attemptState, 'failed');

  const retry = await createCheckout(buyer.token, order._id, {}, { 'Idempotency-Key': 'retry-attempt-key' });
  assert.equal(retry.status, 201, JSON.stringify(retry.body));
  assert.equal((await Product.findOne({ product_code: productCode })).stock, stockAfterOrder);
  assert.equal(gateway.state.calls.ordersCreate.length, 2);
});

test('teardown: disconnect and stop replica set', async () => {
  razorpayUtils.resetClient();
  await mongoose.disconnect();
  if (replset) await replset.stop();
});

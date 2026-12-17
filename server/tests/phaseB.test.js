const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

let replset;
let app;
let User;
let Product;
let Cart;
let Order;

const api = () => request(app);

const makeUser = (n, role = 'customer') => ({
  full_name: `User ${n}`,
  email: `user${n}@example.com`,
  mobile_no: String(9000000000 + n),
  password: 'Password123'
});

async function register(user) {
  const res = await api().post('/user/register').send(user);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.user;
}
async function login(email, password) {
  const res = await api().post('/user/login').send({ email, password });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.token;
}
async function registerAndLogin(n, role = 'customer') {
  const u = makeUser(n, role);
  await register(u);
  if (role === 'admin') {
    await User.updateOne({ email: u.email }, { $set: { role: 'admin' } });
  }
  const token = await login(u.email, u.password);
  const dbUser = await User.findOne({ email: u.email });
  return { token, user: dbUser, creds: u };
}
async function createProduct(token, overrides = {}) {
  const payload = {
    product_code: `P-${Math.random().toString(36).slice(2, 8)}`,
    name: 'Test Product',
    price: 100,
    description: 'desc',
    stock: 10,
    category: 'cat',
    ...overrides
  };
  const res = await api().post('/product/create-product').set('Authorization', `Bearer ${token}`).send(payload);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.product;
}

test('setup: start replica set + app', async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.DB_URL = replset.getUri('cartly_test');
  process.env.JWT_SECRET = 'test-secret-1234567890';
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.NODE_ENV = 'test';

  // require after env set
  app = require('../server');
  const connectDB = require('../middleware/DB');
  await connectDB();
  User = require('../models/userModel');
  Product = require('../models/product');
  Cart = require('../models/cartModel');
  Order = require('../models/orderModel');
});

test('CART: add product, duplicate prevented (increments), view, update, remove, clear', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(1, 'admin');
  const buyer = await registerAndLogin(2, 'customer');
  const p = await createProduct(admin.token, { product_code: 'P100', price: 50, stock: 5 });

  let res = await api().post('/cart/add').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: 'P100', quantity: 1 });
  assert.equal(res.status, 200);
  assert.equal(res.body.cart.items.length, 1);
  assert.equal(res.body.cart.items[0].quantity, 1);
  assert.equal(res.body.cart.totalAmount, 50);

  // duplicate add increments, no duplicate line
  res = await api().post('/cart/add').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: 'P100', quantity: 2 });
  assert.equal(res.status, 200);
  assert.equal(res.body.cart.items.length, 1);
  assert.equal(res.body.cart.items[0].quantity, 3);
  assert.equal(res.body.cart.totalAmount, 150);

  // view cart
  res = await api().get('/cart').set('Authorization', `Bearer ${buyer.token}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.cart.items[0].product.product_code, 'P100');

  // update quantity
  res = await api().put('/cart/update').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: 'P100', quantity: 4 });
  assert.equal(res.status, 200);
  assert.equal(res.body.cart.items[0].quantity, 4);
  assert.equal(res.body.cart.totalAmount, 200);

  // remove
  res = await api().delete('/cart/remove').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: 'P100' });
  assert.equal(res.status, 200);
  assert.equal(res.body.cart.items.length, 0);
  assert.equal(res.body.cart.totalAmount, 0);

  // add then clear
  await api().post('/cart/add').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: 'P100', quantity: 1 });
  res = await api().delete('/cart/clear').set('Authorization', `Bearer ${buyer.token}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.cart.items.length, 0);
});

test('CART: cross-user cart access isolated; insufficient stock and invalid quantity rejected', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(10, 'admin');
  const u1 = await registerAndLogin(11, 'customer');
  const u2 = await registerAndLogin(12, 'customer');
  await createProduct(admin.token, { product_code: 'P200', price: 25, stock: 2 });

  const add1 = await api().post('/cart/add').set('Authorization', `Bearer ${u1.token}`).send({ product_code: 'P200', quantity: 1 });
  assert.equal(add1.status, 200);

  const view2 = await api().get('/cart').set('Authorization', `Bearer ${u2.token}`);
  assert.equal(view2.status, 200);
  assert.deepEqual(view2.body.cart.items, []); // cannot see u1 cart

  // insufficient stock
  const over = await api().post('/cart/add').set('Authorization', `Bearer ${u2.token}`).send({ product_code: 'P200', quantity: 5 });
  assert.equal(over.status, 400);
  assert.match(over.body.message, /Insufficient stock/);

  // invalid quantity
  const badQty = await api().post('/cart/add').set('Authorization', `Bearer ${u2.token}`).send({ product_code: 'P200', quantity: 0 });
  assert.equal(badQty.status, 400);

  // nonexistent product
  const missing = await api().post('/cart/add').set('Authorization', `Bearer ${u2.token}`).send({ product_code: 'NOPE', quantity: 1 });
  assert.equal(missing.status, 404);
});

test('PRICING: client price/total ignored; server uses DB price; price change does not alter existing order', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(20, 'admin');
  const buyer = await registerAndLogin(21, 'customer');
  await createProduct(admin.token, { product_code: 'P300', price: 100, stock: 10 });
  await createProduct(admin.token, { product_code: 'P301', price: 50, stock: 10 });

  // client tries to send price/total/user
  let res = await api().post('/cart/add').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: 'P300', quantity: 2, price: 1, user: buyer.user._id });
  assert.equal(res.status, 400); // validation rejects client price/user

  // legit add
  await api().post('/cart/add').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: 'P300', quantity: 2 });
  await api().post('/cart/add').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: 'P301', quantity: 3 });

  // manipulated create payload (items/total/price) rejected by validation
  res = await api().post('/order/create').set('Authorization', `Bearer ${buyer.token}`).send({ items: [{ product_code: 'P300', quantity: 1, price: 1 }], totalAmount: 1 });
  assert.equal(res.status, 400);

  // real order uses server-side pricing
  res = await api().post('/order/create').set('Authorization', `Bearer ${buyer.token}`).send({
    shippingAddress: { address_line_1: '1 Main', city: 'Pune', state: 'MH', pincode: 411001 }
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const order = res.body.order;
  assert.equal(order.totalAmount, 350); // 2*100 + 3*50
  const item300 = order.items.find(i => i.product_code === 'P300');
  assert.equal(item300.price, 100);
  assert.equal(item300.lineTotal, 200);

  // change product price after order
  await Product.updateOne({ product_code: 'P300' }, { $set: { price: 999 } });
  const fetched = await api().get(`/order/${order._id}`).set('Authorization', `Bearer ${buyer.token}`);
  assert.equal(fetched.status, 200);
  const itemAfter = fetched.body.order.items.find(i => i.product_code === 'P300');
  assert.equal(itemAfter.price, 100); // snapshot preserved
  assert.equal(fetched.body.order.totalAmount, 350);
});

test('INVENTORY: stock deducted on successful order; insufficient inventory blocks; empty cart blocked', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(30, 'admin');
  const buyer = await registerAndLogin(31, 'customer');
  await createProduct(admin.token, { product_code: 'P400', price: 10, stock: 3 });

  // empty cart
  let res = await api().post('/order/create').set('Authorization', `Bearer ${buyer.token}`).send({
    shippingAddress: { address_line_1: '1 Main', city: 'Pune', state: 'MH', pincode: 411001 }
  });
  assert.equal(res.status, 400);

  await api().post('/cart/add').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: 'P400', quantity: 2 });
  res = await api().post('/order/create').set('Authorization', `Bearer ${buyer.token}`).send({
    shippingAddress: { address_line_1: '1 Main', city: 'Pune', state: 'MH', pincode: 411001 }
  });
  assert.equal(res.status, 201);
  const p = await Product.findOne({ product_code: 'P400' });
  assert.equal(p.stock, 1); // deducted

  // cart cleared after order
  const cart = await Cart.findOne({ user: buyer.user._id });
  assert.equal(cart.items.length, 0);

  // insufficient inventory at cart-add level
  const buyer2 = await registerAndLogin(32, 'customer');
  const addOver = await api().post('/cart/add').set('Authorization', `Bearer ${buyer2.token}`).send({ product_code: 'P400', quantity: 2 });
  assert.equal(addOver.status, 400);
  assert.match(addOver.body.message, /Insufficient stock/);

  // insufficient inventory at checkout level (stock reduced after cart add)
  const buyer3 = await registerAndLogin(33, 'customer');
  await createProduct(admin.token, { product_code: 'P401', price: 10, stock: 2 });
  const addOk = await api().post('/cart/add').set('Authorization', `Bearer ${buyer3.token}`).send({ product_code: 'P401', quantity: 2 });
  assert.equal(addOk.status, 200);
  await Product.updateOne({ product_code: 'P401' }, { $set: { stock: 1 } }); // simulate concurrent depletion
  res = await api().post('/order/create').set('Authorization', `Bearer ${buyer3.token}`).send({
    shippingAddress: { address_line_1: '2 Main', city: 'Pune', state: 'MH', pincode: 411001 }
  });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /Insufficient stock/);
  const pAfter = await Product.findOne({ product_code: 'P400' });
  assert.equal(pAfter.stock, 1); // unchanged
  const p401 = await Product.findOne({ product_code: 'P401' });
  assert.equal(p401.stock, 1); // unchanged by failed checkout
});

test('INVENTORY/ORDERS: concurrent checkout does not oversell; transaction keeps consistency', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(40, 'admin');
  const b1 = await registerAndLogin(41, 'customer');
  const b2 = await registerAndLogin(42, 'customer');
  await createProduct(admin.token, { product_code: 'P500', price: 10, stock: 1 });

  await api().post('/cart/add').set('Authorization', `Bearer ${b1.token}`).send({ product_code: 'P500', quantity: 1 });
  await api().post('/cart/add').set('Authorization', `Bearer ${b2.token}`).send({ product_code: 'P500', quantity: 1 });

  const payload = { shippingAddress: { address_line_1: '1 Main', city: 'Pune', state: 'MH', pincode: 411001 } };
  const [r1, r2] = await Promise.all([
    api().post('/order/create').set('Authorization', `Bearer ${b1.token}`).send(payload),
    api().post('/order/create').set('Authorization', `Bearer ${b2.token}`).send(payload)
  ]);

  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [201, 400]);
  const p = await Product.findOne({ product_code: 'P500' });
  assert.equal(p.stock, 0);
  const orders = await Order.find({ 'items.product_code': 'P500' });
  assert.equal(orders.length, 1);
});

test('ORDERS: history/ownership, unauthorized access blocked, invalid transitions, cancellation restores stock once', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(50, 'admin');
  const b1 = await registerAndLogin(51, 'customer');
  const b2 = await registerAndLogin(52, 'customer');
  await createProduct(admin.token, { product_code: 'P600', price: 30, stock: 5 });

  await api().post('/cart/add').set('Authorization', `Bearer ${b1.token}`).send({ product_code: 'P600', quantity: 2 });
  const createRes = await api().post('/order/create').set('Authorization', `Bearer ${b1.token}`).send({
    shippingAddress: { address_line_1: '1 Main', city: 'Pune', state: 'MH', pincode: 411001 }
  });
  assert.equal(createRes.status, 201);
  const orderId = createRes.body.order._id;

  // history - own
  const mine = await api().get('/order').set('Authorization', `Bearer ${b1.token}`);
  assert.equal(mine.status, 200);
  assert.equal(mine.body.orders.length, 1);
  assert.equal(mine.body.orders[0]._id, orderId);

  // other user cannot access
  const other = await api().get(`/order/${orderId}`).set('Authorization', `Bearer ${b2.token}`);
  assert.equal(other.status, 403);

  // admin can access and list all
  const adminGet = await api().get(`/order/${orderId}`).set('Authorization', `Bearer ${admin.token}`);
  assert.equal(adminGet.status, 200);
  const adminList = await api().get('/order').set('Authorization', `Bearer ${admin.token}`);
  assert.equal(adminList.status, 200);
  assert.equal(adminList.body.orders.length >= 1, true);

  // invalid transition (Pending -> Delivered not allowed)
  const bad = await api().put(`/order/update/${orderId}`).set('Authorization', `Bearer ${admin.token}`).send({ status: 'Delivered' });
  assert.equal(bad.status, 400);

  // valid admin transition Pending -> Confirmed
  const ok = await api().put(`/order/update/${orderId}`).set('Authorization', `Bearer ${admin.token}`).send({ status: 'Confirmed' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.order.status, 'Confirmed');

  // customer cannot set non-cancel status
  const custBad = await api().put(`/order/update/${orderId}`).set('Authorization', `Bearer ${b1.token}`).send({ status: 'Shipped' });
  assert.equal(custBad.status, 403);

  // cancel (eligible, unpaid) restores stock
  const cancel = await api().post(`/order/${orderId}/cancel`).set('Authorization', `Bearer ${b1.token}`).send({ reason: 'changed mind' });
  assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
  assert.equal(cancel.body.order.status, 'Cancelled');
  assert.equal(cancel.body.order.inventoryRestored, true);
  const p = await Product.findOne({ product_code: 'P600' });
  assert.equal(p.stock, 5); // restored

  // duplicate cancel blocked / no double restore
  const cancel2 = await api().post(`/order/${orderId}/cancel`).set('Authorization', `Bearer ${b1.token}`).send({ reason: 'again' });
  assert.equal(cancel2.status, 400);
  const p2 = await Product.findOne({ product_code: 'P600' });
  assert.equal(p2.stock, 5);
});

test('ORDERS: shipped cannot be cancelled; delete restricted to admin+cancelled', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(60, 'admin');
  const buyer = await registerAndLogin(61, 'customer');
  await createProduct(admin.token, { product_code: 'P700', price: 10, stock: 5 });
  await api().post('/cart/add').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: 'P700', quantity: 1 });
  const createRes = await api().post('/order/create').set('Authorization', `Bearer ${buyer.token}`).send({
    shippingAddress: { address_line_1: '1 Main', city: 'Pune', state: 'MH', pincode: 411001 }
  });
  const id = createRes.body.order._id;
  await api().put(`/order/update/${id}`).set('Authorization', `Bearer ${admin.token}`).send({ status: 'Confirmed' });
  await api().put(`/order/update/${id}`).set('Authorization', `Bearer ${admin.token}`).send({ status: 'Shipped' });
  const cancel = await api().post(`/order/${id}/cancel`).set('Authorization', `Bearer ${buyer.token}`).send({});
  assert.equal(cancel.status, 400);

  // non-admin delete forbidden
  const delUser = await api().delete(`/order/delete/${id}`).set('Authorization', `Bearer ${buyer.token}`);
  assert.equal([401,403].includes(delUser.status), true);

  // admin cannot delete non-cancelled
  const delAdmin = await api().delete(`/order/delete/${id}`).set('Authorization', `Bearer ${admin.token}`);
  assert.equal(delAdmin.status, 400);
});

test('TRANSACTION: order create rolls back on mid-transaction failure (no stock deduction, no order, cart intact)', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(70, 'admin');
  const buyer = await registerAndLogin(71, 'customer');
  await createProduct(admin.token, { product_code: 'P800', price: 10, stock: 5 });
  await api().post('/cart/add').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: 'P800', quantity: 2 });

  // Force failure by making Cart.prototype.save throw once during the transaction
  const originalSave = Cart.prototype.save;
  let thrown = false;
  Cart.prototype.save = async function (...args) {
    if (!thrown && this.isNew === false && Array.isArray(this.items) && this.items.length === 0) {
      thrown = true;
      throw new Error('forced failure');
    }
    return originalSave.apply(this, args);
  };

  const res = await api().post('/order/create').set('Authorization', `Bearer ${buyer.token}`).send({
    shippingAddress: { address_line_1: '1 Main', city: 'Pune', state: 'MH', pincode: 411001 }
  });
  Cart.prototype.save = originalSave;

  assert.equal(res.status, 500);
  const p = await Product.findOne({ product_code: 'P800' });
  assert.equal(p.stock, 5); // rolled back
  const orders = await Order.find({});
  assert.equal(orders.length, 0); // rolled back
  const cart = await Cart.findOne({ user: buyer.user._id });
  assert.equal(cart.items.length, 1); // cart intact
  assert.equal(cart.items[0].quantity, 2);
});


test('IDEMPOTENCY: same key replay, different users same key, failed create then retry, no duplicate stock deduction', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(90, 'admin');
  const u1 = await registerAndLogin(91, 'customer');
  const u2 = await registerAndLogin(92, 'customer');
  await createProduct(admin.token, { product_code: 'P900', price: 10, stock: 5 });

  await api().post('/cart/add').set('Authorization', `Bearer ${u1.token}`).send({ product_code: 'P900', quantity: 1 });
  const key = 'idem-key-123';
  const first = await api().post('/order/create').set('Authorization', `Bearer ${u1.token}`).set('Idempotency-Key', key)
    .send({ shippingAddress: { address_line_1: '1 Main', city: 'Pune', state: 'MH', pincode: 411001 } });
  assert.equal(first.status, 201);
  const orderId = first.body.order._id;

  // replay same key
  const replay = await api().post('/order/create').set('Authorization', `Bearer ${u1.token}`).set('Idempotency-Key', key)
    .send({ shippingAddress: { address_line_1: '1 Main', city: 'Pune', state: 'MH', pincode: 411001 } });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.order._id, orderId);
  const ordersU1 = await Order.find({ user: u1.user._id });
  assert.equal(ordersU1.length, 1);
  const pAfterReplay = await Product.findOne({ product_code: 'P900' });
  assert.equal(pAfterReplay.stock, 4);

  // different user same key -> separate order
  await api().post('/cart/add').set('Authorization', `Bearer ${u2.token}`).send({ product_code: 'P900', quantity: 1 });
  const other = await api().post('/order/create').set('Authorization', `Bearer ${u2.token}`).set('Idempotency-Key', key)
    .send({ shippingAddress: { address_line_1: '2 Main', city: 'Pune', state: 'MH', pincode: 411001 } });
  assert.equal(other.status, 201);
  assert.notEqual(other.body.order._id, orderId);
  const pAfterOther = await Product.findOne({ product_code: 'P900' });
  assert.equal(pAfterOther.stock, 3);

  // failed creation then retry with same key (force failure on first attempt)
  const u3 = await registerAndLogin(93, 'customer');
  await createProduct(admin.token, { product_code: 'P901', price: 10, stock: 2 });
  await api().post('/cart/add').set('Authorization', `Bearer ${u3.token}`).send({ product_code: 'P901', quantity: 1 });
  const originalSave = Cart.prototype.save;
  let thrown = false;
  Cart.prototype.save = async function (...args) {
    if (!thrown && this.isNew === false && Array.isArray(this.items) && this.items.length === 0) {
      thrown = true;
      throw new Error('forced failure');
    }
    return originalSave.apply(this, args);
  };
  const fail = await api().post('/order/create').set('Authorization', `Bearer ${u3.token}`).set('Idempotency-Key', 'retry-key')
    .send({ shippingAddress: { address_line_1: '3 Main', city: 'Pune', state: 'MH', pincode: 411001 } });
  Cart.prototype.save = originalSave;
  assert.equal(fail.status, 500);
  const p901AfterFail = await Product.findOne({ product_code: 'P901' });
  assert.equal(p901AfterFail.stock, 2); // no deduction
  const ordersAfterFail = await Order.find({ user: u3.user._id });
  assert.equal(ordersAfterFail.length, 0);

  const retry = await api().post('/order/create').set('Authorization', `Bearer ${u3.token}`).set('Idempotency-Key', 'retry-key')
    .send({ shippingAddress: { address_line_1: '3 Main', city: 'Pune', state: 'MH', pincode: 411001 } });
  assert.equal(retry.status, 201);
  const p901AfterRetry = await Product.findOne({ product_code: 'P901' });
  assert.equal(p901AfterRetry.stock, 1);
  const ordersAfterRetry = await Order.find({ user: u3.user._id });
  assert.equal(ordersAfterRetry.length, 1);
});

test('IDEMPOTENCY: concurrent same-key requests create only one order and deduct stock once', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(95, 'admin');
  const u = await registerAndLogin(96, 'customer');
  await createProduct(admin.token, { product_code: 'P950', price: 10, stock: 5 });
  await api().post('/cart/add').set('Authorization', `Bearer ${u.token}`).send({ product_code: 'P950', quantity: 1 });
  const payload = { shippingAddress: { address_line_1: '1 Main', city: 'Pune', state: 'MH', pincode: 411001 } };
  const [r1, r2] = await Promise.all([
    api().post('/order/create').set('Authorization', `Bearer ${u.token}`).set('Idempotency-Key', 'same-key').send(payload),
    api().post('/order/create').set('Authorization', `Bearer ${u.token}`).set('Idempotency-Key', 'same-key').send(payload)
  ]);
  assert.ok([200,201].includes(r1.status));
  assert.ok([200,201].includes(r2.status));
  assert.ok(r1.status === 201 || r2.status === 201);
  const orders = await Order.find({ user: u.user._id });
  assert.equal(orders.length, 1);
  const p = await Product.findOne({ product_code: 'P950' });
  assert.equal(p.stock, 4);
});
test('teardown', async () => {
  await mongoose.disconnect();
  if (replset) await replset.stop();
});


const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

let replset;
let app;
let User;
let Product;
let Category;
let Wishlist;
let Cart;
let Order;

const api = () => request(app);

const makeUser = (n) => ({
  full_name: `User ${n}`,
  email: `user${n}@example.com`,
  mobile_no: String(8000000000 + n),
  password: 'Password123'
});

async function registerAndLogin(n, role = 'customer') {
  const u = makeUser(n);
  let res = await api().post('/user/register').send(u);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  if (role === 'admin') await User.updateOne({ email: u.email }, { $set: { role: 'admin' } });
  res = await api().post('/user/login').send({ email: u.email, password: u.password });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const dbUser = await User.findOne({ email: u.email });
  return { token: res.body.token, user: dbUser, creds: u };
}

async function createCategory(token, overrides = {}) {
  const payload = { name: `Cat-${Math.random().toString(36).slice(2,8)}`, description: 'desc', ...overrides };
  const res = await api().post('/category').set('Authorization', `Bearer ${token}`).send(payload);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.category;
}
async function createProduct(token, overrides = {}) {
  const payload = {
    product_code: `PC-${Math.random().toString(36).slice(2,8)}`,
    name: 'Test Product',
    price: 100,
    description: 'A product description',
    stock: 10,
    category: overrides.category || 'DefaultCat',
    ...overrides
  };
  const res = await api().post('/product/create-product').set('Authorization', `Bearer ${token}`).send(payload);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.product;
}

test('setup: start replica set + app', async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.DB_URL = replset.getUri('cartly_phasec_test');
  process.env.JWT_SECRET = 'test-secret-phasec-1234567890';
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.NODE_ENV = 'test';

  app = require('../server');
  const connectDB = require('../middleware/DB');
  await connectDB();
  User = require('../models/userModel');
  Product = require('../models/product');
  Category = require('../models/categoryModel');
  Wishlist = require('../models/wishlistModel');
  Cart = require('../models/cartModel');
  Order = require('../models/orderModel');
});

test('CATEGORIES: admin CRUD, duplicate/invalid name rejected, public list', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(1, 'admin');
  const user = await registerAndLogin(2, 'customer');

  const cat = await createCategory(admin.token, { name: 'Electronics' });
  assert.equal(cat.name, 'Electronics');

  // duplicate (case-insensitive)
  const dup = await api().post('/category').set('Authorization', `Bearer ${admin.token}`).send({ name: 'electronics' });
  assert.equal(dup.status, 409);

  // invalid id
  const badGet = await api().get('/category/not-an-id');
  assert.equal(badGet.status, 400);

  // non-admin cannot create
  const forbid = await api().post('/category').set('Authorization', `Bearer ${user.token}`).send({ name: 'Nope' });
  assert.equal(forbid.status, 403);

  // update
  const upd = await api().put(`/category/${cat._id}`).set('Authorization', `Bearer ${admin.token}`).send({ name: 'Electronics & Gadgets' });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.category.name, 'Electronics & Gadgets');

  // list public
  const list = await api().get('/category');
  assert.equal(list.status, 200);
  assert.ok(list.body.categories.some(c => c.name === 'Electronics & Gadgets'));
});

test('CATEGORIES: cannot delete category with active products unless reassigned', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(10, 'admin');
  const catA = await createCategory(admin.token, { name: 'CatA' });
  const catB = await createCategory(admin.token, { name: 'CatB' });
  const p = await createProduct(admin.token, { product_code: 'P-CAT-1', category: catA.name, stock: 5 });

  // delete blocked
  const blocked = await api().delete(`/category/${catA._id}`).set('Authorization', `Bearer ${admin.token}`);
  assert.equal(blocked.status, 409);

  // invalid reassign target
  const badReassign = await api().delete(`/category/${catA._id}`).set('Authorization', `Bearer ${admin.token}`).send({ reassignTo: catA._id });
  assert.equal(badReassign.status, 400);

  // reassign then delete
  const ok = await api().delete(`/category/${catA._id}`).set('Authorization', `Bearer ${admin.token}`).send({ reassignTo: catB._id });
  assert.equal(ok.status, 200);
  const product = await Product.findOne({ product_code: 'P-CAT-1' });
  assert.equal(product.category, 'CatB');
  assert.equal(String(product.categoryRef), String(catB._id));
});

test('PRODUCTS: listing pagination/search/filter/sort and inactive handling', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(20, 'admin');
  const user = await registerAndLogin(21, 'customer');
  const cat1 = await createCategory(admin.token, { name: 'Books' });
  const cat2 = await createCategory(admin.token, { name: 'Games' });

  await createProduct(admin.token, { product_code: 'B1', name: 'Alpha Book', description: 'Learn JS', price: 10, stock: 5, category: cat1._id });
  await createProduct(admin.token, { product_code: 'B2', name: 'Beta Book', description: 'Learn Node', price: 30, stock: 0, category: cat1.name });
  await createProduct(admin.token, { product_code: 'G1', name: 'Gamma Game', description: 'Fun', price: 20, stock: 3, category: cat2._id, isActive: true });
  const inactive = await createProduct(admin.token, { product_code: 'B3', name: 'Hidden Book', description: 'Secret', price: 40, stock: 2, category: cat1._id });
  // deactivate
  await api().patch(`/product/${inactive.product_code}/active`).set('Authorization', `Bearer ${admin.token}`).send({ isActive: false });

  // public list hides inactive
  let res = await api().get('/product?page=1&limit=2&sort=price_asc');
  assert.equal(res.status, 200);
  assert.equal(res.body.products.length, 2);
  assert.equal(res.body.pagination.total, 3);
  assert.equal(res.body.pagination.pages, 2);
  assert.deepEqual(res.body.products.map(p => p.product_code), ['B1','G1']);

  // search by name/description/code
  res = await api().get('/product?search=learn');
  assert.equal(res.status, 200);
  assert.equal(res.body.products.length, 2);
  res = await api().get('/product?search=G1');
  assert.equal(res.body.products.length, 1);

  // filter by category + price range + inStock
  res = await api().get(`/product?category=${cat1._id}&minPrice=5&maxPrice=25&inStock=true`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.products.map(p=>p.product_code), ['B1']);

  // sort price desc
  res = await api().get('/product?sort=price_desc');
  assert.deepEqual(res.body.products.map(p=>p.product_code), ['B2','G1','B1']);

  // invalid sort
  res = await api().get('/product?sort=bad');
  assert.equal(res.status, 400);

  // admin can include inactive
  res = await api().get('/product?includeInactive=true').set('Authorization', `Bearer ${admin.token}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.pagination.total, 4);

  // non-admin includeInactive is ignored
  res = await api().get('/product?includeInactive=true').set('Authorization', `Bearer ${user.token}`);
  assert.equal(res.body.pagination.total, 3);

  // product detail hides inactive from public
  res = await api().get(`/product/find/${inactive.product_code}`);
  assert.equal(res.status, 404);
  // admin can see
  res = await api().get(`/product/find/${inactive.product_code}`).set('Authorization', `Bearer ${admin.token}`);
  assert.equal(res.status, 200);
});

test('PRODUCTS: related products, admin protections, invalid IDs, update/category validation', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(30, 'admin');
  const user = await registerAndLogin(31, 'customer');
  const cat = await createCategory(admin.token, { name: 'Phones' });
  const other = await createCategory(admin.token, { name: 'Laptops' });
  const p1 = await createProduct(admin.token, { product_code: 'PH1', name: 'Phone 1', price: 100, stock: 5, category: cat._id, description: 'd' });
  const p2 = await createProduct(admin.token, { product_code: 'PH2', name: 'Phone 2', price: 200, stock: 5, category: cat._id, description: 'd' });
  await createProduct(admin.token, { product_code: 'LP1', name: 'Laptop 1', price: 900, stock: 5, category: other._id, description: 'd' });

  // related
  const rel = await api().get('/product/PH1/related');
  assert.equal(rel.status, 200);
  assert.deepEqual(rel.body.products.map(p=>p.product_code), ['PH2']);

  // non-admin cannot create/update/delete
  const noCreate = await api().post('/product/create-product').set('Authorization', `Bearer ${user.token}`).send({ product_code:'X', name:'x', price:1, description:'d', stock:1, category:cat._id });
  assert.equal(noCreate.status, 403);
  const noUpdate = await api().put('/product/update/PH1').set('Authorization', `Bearer ${user.token}`).send({ name: 'Hack' });
  assert.equal(noUpdate.status, 403);
  const noDelete = await api().delete('/product/delete/PH1').set('Authorization', `Bearer ${user.token}`);
  assert.equal([401,403].includes(noDelete.status), true);

  // invalid product update (bad price)
  const badPrice = await api().put('/product/update/PH1').set('Authorization', `Bearer ${admin.token}`).send({ price: -1 });
  assert.equal(badPrice.status, 400);

  // invalid category on create
  const badCat = await api().post('/product/create-product').set('Authorization', `Bearer ${admin.token}`).send({ product_code:'BADCAT', name:'x', price:1, description:'d', stock:1, category:'ffffffffffffffffffffffff' });
  assert.equal(badCat.status, 400);

  // update category and stock/price
  const upd = await api().put('/product/update/PH1').set('Authorization', `Bearer ${admin.token}`).send({ category: other.name, stock: 9, price: 150, name: 'Phone 1b' });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.product.category, 'Laptops');
  assert.equal(upd.body.product.stock, 9);
  assert.equal(upd.body.product.price, 150);

  // activate/deactivate endpoint
  const deact = await api().patch('/product/PH2/active').set('Authorization', `Bearer ${admin.token}`).send({ isActive: false });
  assert.equal(deact.status, 200);
  assert.equal(deact.body.product.isActive, false);
});

test('PRODUCTS: order-referenced product is deactivated instead of hard-deleted', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(40, 'admin');
  const buyer = await registerAndLogin(41, 'customer');
  const cat = await createCategory(admin.token, { name: 'OrderCat' });
  await createProduct(admin.token, { product_code: 'ORDP1', name: 'Order Product', price: 50, stock: 5, category: cat._id, description: 'd' });

  // create order (uses Phase B flow)
  let res = await api().post('/cart/add').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: 'ORDP1', quantity: 1 });
  assert.equal(res.status, 200);
  res = await api().post('/order/create').set('Authorization', `Bearer ${buyer.token}`).send({
    shippingAddress: { address_line_1: '1 Main', city: 'Pune', state: 'MH', pincode: 411001 }
  });
  assert.equal(res.status, 201);

  // delete should soft-deactivate
  res = await api().delete('/product/delete/ORDP1').set('Authorization', `Bearer ${admin.token}`);
  assert.equal(res.status, 200);
  assert.match(res.body.message, /deactivated/i);
  const p = await Product.findOne({ product_code: 'ORDP1' });
  assert.ok(p);
  assert.equal(p.isActive, false);

  // product not returned by public list/detail
  res = await api().get('/product/find/ORDP1');
  assert.equal(res.status, 404);
});

test('WISHLIST: add/fetch/remove/clear, duplicates prevented, user isolation, invalid/inactive products', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(50, 'admin');
  const u1 = await registerAndLogin(51, 'customer');
  const u2 = await registerAndLogin(52, 'customer');
  const cat = await createCategory(admin.token, { name: 'WishCat' });
  const p1 = await createProduct(admin.token, { product_code: 'W1', name: 'Wish 1', price: 10, stock: 5, category: cat._id, description: 'd' });
  const p2 = await createProduct(admin.token, { product_code: 'W2', name: 'Wish 2', price: 20, stock: 5, category: cat._id, description: 'd' });

  // add
  let res = await api().post('/wishlist/add').set('Authorization', `Bearer ${u1.token}`).send({ productId: p1._id });
  assert.equal(res.status, 200);
  assert.equal(res.body.wishlist.products.length, 1);

  // duplicate prevented (no duplicate entries)
  res = await api().post('/wishlist/add').set('Authorization', `Bearer ${u1.token}`).send({ product_code: 'W1' });
  assert.equal(res.status, 200);
  assert.equal(res.body.wishlist.products.length, 1);

  // add second
  res = await api().post('/wishlist/add').set('Authorization', `Bearer ${u1.token}`).send({ productId: p2._id });
  assert.equal(res.status, 200);
  assert.equal(res.body.wishlist.products.length, 2);

  // fetch
  res = await api().get('/wishlist').set('Authorization', `Bearer ${u1.token}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.wishlist.products.length, 2);

  // isolation: u2 cannot see u1 wishlist
  res = await api().get('/wishlist').set('Authorization', `Bearer ${u2.token}`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.wishlist.products, []);

  // u2 cannot remove u1's product by spoofing user id (no endpoint accepts it) - but ensure remove only affects own wishlist
  res = await api().delete(`/wishlist/remove/${p1._id}`).set('Authorization', `Bearer ${u2.token}`);
  assert.equal(res.status, 404); // not in u2 wishlist
  const u1After = await api().get('/wishlist').set('Authorization', `Bearer ${u1.token}`);
  assert.equal(u1After.body.wishlist.products.length, 2);

  // remove
  res = await api().delete(`/wishlist/remove/${p1._id}`).set('Authorization', `Bearer ${u1.token}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.wishlist.products.length, 1);

  // clear
  res = await api().delete('/wishlist/clear').set('Authorization', `Bearer ${u1.token}`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.wishlist.products, []);

  // invalid product id
  res = await api().post('/wishlist/add').set('Authorization', `Bearer ${u1.token}`).send({ productId: 'bad-id' });
  assert.equal(res.status, 400);

  // nonexistent product
  res = await api().post('/wishlist/add').set('Authorization', `Bearer ${u1.token}`).send({ productId: 'ffffffffffffffffffffffff' });
  assert.equal(res.status, 404);

  // inactive product cannot be added
  await api().patch(`/product/${p2.product_code}/active`).set('Authorization', `Bearer ${admin.token}`).send({ isActive: false });
  res = await api().post('/wishlist/add').set('Authorization', `Bearer ${u1.token}`).send({ productId: p2._id });
  assert.equal(res.status, 404);

  // missing payload
  res = await api().post('/wishlist/add').set('Authorization', `Bearer ${u1.token}`).send({});
  assert.equal(res.status, 400);
});

test('REGRESSION: Phase B cart/order flow still works (server-side pricing, stock deduction)', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(60, 'admin');
  const buyer = await registerAndLogin(61, 'customer');
  await createProduct(admin.token, { product_code: 'RB1', name: 'Reg Prod', price: 25, stock: 3, category: 'RegCat', description: 'd' });

  let res = await api().post('/cart/add').set('Authorization', `Bearer ${buyer.token}`).send({ product_code: 'RB1', quantity: 2 });
  assert.equal(res.status, 200);
  assert.equal(res.body.cart.totalAmount, 50);

  res = await api().post('/order/create').set('Authorization', `Bearer ${buyer.token}`).send({ shippingAddress: { address_line_1: '1 Main', city: 'Pune', state: 'MH', pincode: 411001 } });
  assert.equal(res.status, 201);
  assert.equal(res.body.order.totalAmount, 50);
  const prod = await Product.findOne({ product_code: 'RB1' });
  assert.equal(prod.stock, 1);
});


test('AUTH/USER: inactive login blocked; deletion blocked with active orders; soft-delete preserves order history', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(70, 'admin');
  const buyer = await registerAndLogin(71, 'customer');
  const cat = await createCategory(admin.token, { name: 'DelCat' });
  await createProduct(admin.token, { product_code: 'DEL1', name: 'Del Prod', price: 10, stock: 5, category: cat._id, description: 'd' });

  // inactive user cannot login
  await User.updateOne({ _id: buyer.user._id }, { $set: { isActive: 'InActive' } });
  const inactiveLogin = await api().post('/user/login').send({ email: buyer.creds.email, password: buyer.creds.password });
  assert.equal(inactiveLogin.status, 403);

  // reactivate for order flow
  await User.updateOne({ _id: buyer.user._id }, { $set: { isActive: 'Active' } });
  const login2 = await api().post('/user/login').send({ email: buyer.creds.email, password: buyer.creds.password });
  const token2 = login2.body.token;

  await api().post('/cart/add').set('Authorization', `Bearer ${token2}`).send({ product_code: 'DEL1', quantity: 1 });
  const orderRes = await api().post('/order/create').set('Authorization', `Bearer ${token2}`).send({ shippingAddress: { address_line_1: '1 Main', city: 'Pune', state: 'MH', pincode: 411001 } });
  assert.equal(orderRes.status, 201);
  const orderId = orderRes.body.order._id;

  // cannot delete with active order
  const delBlocked = await api().delete(`/user/${buyer.user._id}`).set('Authorization', `Bearer ${token2}`);
  assert.equal(delBlocked.status, 409);

  // cancel order (admin) then delete should soft-delete (preserve history)
  await api().post(`/order/${orderId}/cancel`).set('Authorization', `Bearer ${admin.token}`).send({ reason: 'test' });
  const delOk = await api().delete(`/user/${buyer.user._id}`).set('Authorization', `Bearer ${admin.token}`);
  assert.equal(delOk.status, 200);
  assert.match(delOk.body.message, /order history preserved/i);

  const dbUser = await User.findById(buyer.user._id);
  assert.ok(dbUser);
  assert.equal(dbUser.isActive, 'InActive');
  assert.notEqual(dbUser.email, buyer.creds.email);
  const orderStill = await Order.findById(orderId);
  assert.ok(orderStill); // preserved
  const cart = await Cart.findOne({ user: buyer.user._id });
  const wl = await Wishlist.findOne({ user: buyer.user._id });
  assert.equal(cart, null);
  assert.equal(wl, null);

  // cannot delete another user without auth/ownership
  const other = await registerAndLogin(72, 'customer');
  const other2 = await registerAndLogin(73, 'customer');
  const forbidden = await api().delete(`/user/${other.user._id}`).set('Authorization', `Bearer ${other2.token}`);
  assert.equal(forbidden.status, 403);
});

test('AUTH/USER: user with no orders is hard-deleted', async () => {
  await mongoose.connection.db.dropDatabase();
  const u = await registerAndLogin(80, 'customer');
  const res = await api().delete(`/user/${u.user._id}`).set('Authorization', `Bearer ${u.token}`);
  assert.equal(res.status, 200);
  assert.match(res.body.message, /deleted successfully/i);
  const dbUser = await User.findById(u.user._id);
  assert.equal(dbUser, null);
});
test('teardown', async () => {
  await mongoose.disconnect();
  if (replset) await replset.stop();
});


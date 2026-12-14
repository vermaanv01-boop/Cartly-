const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.PORT = '3099';
process.env.JWT_SECRET = 'test_secret_1234567890';
process.env.JWT_EXPIRES_IN = '1h';
process.env.CORS_ORIGINS = 'http://localhost:3000';

const app = require('./server');
const User = require('./models/userModel');
const Product = require('./models/product');
const Cart = require('./models/cartModel');
const Order = require('./models/orderModel');

const results = [];
function log(name, ok, detail='') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} - ${name}${detail ? ' :: ' + detail : ''}`);
}
async function req(method, urlPath, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`http://127.0.0.1:${process.env.PORT}${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  return { status: res.status, data };
}

(async () => {
  const mongod = await MongoMemoryServer.create();
  process.env.DB_URL = mongod.getUri();
  await mongoose.connect(process.env.DB_URL);
  const server = app.listen(process.env.PORT);

  try {
    const adminPass = 'AdminPass1';
    const userPass = 'UserPass1';
    const admin = await User.create({ full_name:'Admin', email:'admin@test.com', mobile_no:'9999999999', password: await require('bcrypt').hash(adminPass,10), role:'admin' });
    const user = await User.create({ full_name:'User', email:'user@test.com', mobile_no:'8888888888', password: await require('bcrypt').hash(userPass,10), role:'customer' });
    const user2 = await User.create({ full_name:'User2', email:'user2@test.com', mobile_no:'7777777777', password: await require('bcrypt').hash(userPass,10), role:'customer' });

    // login
    let r = await req('POST','/user/login',{email:'user@test.com', password:userPass});
    log('Login success', r.status===200 && !!r.data.token, `status=${r.status}`);
    const userToken = r.data.token;
    r = await req('POST','/user/login',{email:'admin@test.com', password:adminPass});
    log('Admin login success', r.status===200 && !!r.data.token, `status=${r.status}`);
    const adminToken = r.data.token;

    r = await req('POST','/user/login',{email:'user@test.com', password:'wrong'});
    log('Login invalid password rejected', r.status===401, `status=${r.status}`);

    // register duplicate
    r = await req('POST','/user/register',{full_name:'Dup', email:'user@test.com', mobile_no:'7000000000', password:'UserPass1'});
    log('Duplicate email rejected', r.status===409, `status=${r.status}`);

    // registration validation
    r = await req('POST','/user/register',{full_name:'Bad', email:'bad', mobile_no:'123', password:'short'});
    log('Register validation rejects bad input', r.status===400, `status=${r.status}`);

    // mass assignment attempt
    r = await req('POST','/user/register',{full_name:'Hacker', email:'hacker@test.com', mobile_no:'7000000001', password:'UserPass1', role:'admin', isActive:'Banned', tokenVersion:99});
    log('Register mass-assignment blocked (role not admin)', r.status===201 && r.data.user.role==='customer' && r.data.user.isActive!=='Banned', `status=${r.status} role=${r.data?.user?.role} active=${r.data?.user?.isActive}`);

    // protected route without token
    r = await req('GET','/user/me');
    log('Protected route rejects missing token', r.status===401, `status=${r.status}`);

    // invalid token
    r = await req('GET','/user/me', null, 'invalid.token.here');
    log('Invalid token rejected', r.status===401, `status=${r.status}`);

    // expired token
    const expired = jwt.sign({ id: user._id.toString(), role:'customer', tokenVersion:0 }, process.env.JWT_SECRET, { expiresIn: -10 });
    r = await req('GET','/user/me', null, expired);
    log('Expired token rejected', r.status===401, `status=${r.status} msg=${r.data?.message}`);

    // customer cannot list users
    r = await req('GET','/user', null, userToken);
    log('Customer cannot list all users', r.status===403, `status=${r.status}`);
    r = await req('GET','/user', null, adminToken);
    log('Admin can list users', r.status===200 && Array.isArray(r.data.users), `status=${r.status}`);

    // cross-user access
    r = await req('GET',`/user/${user2._id}`, null, userToken);
    log('Cross-user GET blocked', r.status===403, `status=${r.status}`);
    r = await req('GET',`/user/${user._id}`, null, userToken);
    log('Self GET allowed', r.status===200, `status=${r.status}`);

    // mass assignment on update
    r = await req('PUT',`/user/${user._id}`, { role:'admin', isActive:'Banned', full_name:'User Updated' }, userToken);
    log('Self update blocks role/isActive escalation', r.status===400, `status=${r.status}`);
    r = await req('PUT',`/user/${user._id}`, { full_name:'User Updated' }, userToken);
    log('Self update allowed for safe field', r.status===200 && r.data.user.full_name==='User Updated', `status=${r.status}`);

    // product permissions
    r = await req('POST','/product/create-product', { product_code:'P1', name:'Prod1', price:100, description:'d', stock:10, category:'c' }, userToken);
    log('Customer cannot create product', r.status===403, `status=${r.status}`);
    r = await req('POST','/product/create-product', { product_code:'P1', name:'Prod1', price:100, description:'d', stock:10, category:'c' }, adminToken);
    log('Admin can create product', r.status===201, `status=${r.status}`);
    r = await req('GET','/product');
    log('Public can list products', r.status===200 && r.data.products.length===1, `status=${r.status}`);

    // cart uses authenticated user (userID in body rejected)
    r = await req('POST','/cart/add', { userID: user2._id.toString(), product_code:'P1', quantity:1 }, userToken);
    log('Cart rejects client-supplied userID', r.status===400, `status=${r.status}`);
    r = await req('POST','/cart/add', { product_code:'P1', quantity:2 }, userToken);
    log('Cart add works for authenticated user', r.status===200, `status=${r.status}`);
    r = await req('GET','/cart', null, userToken);
    log('Cart view returns own cart', r.status===200 && r.data.cart.items.length===1, `status=${r.status}`);

    // order uses authenticated user and ignores client total/user
    r = await req('POST','/order/create', { user: user2._id.toString(), totalAmount:1, items:[{product_code:'P1', quantity:1}] }, userToken);
    log('Order create rejects client user/total fields', r.status===400, `status=${r.status}`);
    r = await req('POST','/order/create', { items:[{product_code:'P1', quantity:1}] }, userToken);
    const orderId = r.data?.order?._id;
    log('Order create works for authenticated user (server prices)', r.status===201 && r.data.order.totalAmount===100, `status=${r.status} total=${r.data?.order?.totalAmount}`);

    // cross-user order access
    const user2Token = (await req('POST','/user/login',{email:'user2@test.com', password:userPass})).data.token;
    r = await req('GET',`/order/${orderId}`, null, user2Token);
    log('Cross-user order access blocked', r.status===403, `status=${r.status}`);
    r = await req('GET',`/order/${orderId}`, null, userToken);
    log('Owner can access own order', r.status===200, `status=${r.status}`);
    r = await req('GET','/order', null, adminToken);
    log('Admin can list all orders', r.status===200 && r.data.orders.length>=1, `status=${r.status}`);

    // logout invalidates token
    r = await req('POST','/user/logout', {}, userToken);
    log('Logout succeeds', r.status===200, `status=${r.status}`);
    r = await req('GET','/user/me', null, userToken);
    log('Logged-out token rejected', r.status===401, `status=${r.status}`);

    // error format / invalid object id
    r = await req('GET','/user/not-an-id', null, adminToken);
    log('Invalid ObjectId returns 400 standardized error', r.status===400 && r.data.success===false, `status=${r.status}`);

    const passCount = results.filter(x=>x.ok).length;
    const failCount = results.length - passCount;
    console.log(`SUMMARY: ${passCount}/${results.length} passed, ${failCount} failed`);
    if (failCount) process.exitCode = 1;
  } finally {
    await new Promise((resolve)=>server.close(resolve));
    await mongoose.disconnect();
    await mongod.stop();
  }
})().catch((e)=>{ console.error('TEST_RUN_ERROR', e); process.exit(1); });

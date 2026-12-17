const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

let replset;
let app;
let User;

const api = () => request(app);
const makeUser = (n) => ({ full_name: \`User \${n}\`, email: \`user\${n}@example.com\`, mobile_no: String(7000000000 + n), password: 'Password123' });

async function register(payload) { return api().post('/user/register').send(payload); }
async function login(email, password) { return api().post('/user/login').send({ email, password }); }
async function registerAndLogin(n, role='customer') {
  const u = makeUser(n);
  const reg = await register(u);
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  if (role === 'admin') await User.updateOne({ email: u.email }, { $set: { role: 'admin' } });
  const l = await login(u.email, u.password);
  assert.equal(l.status, 200, JSON.stringify(l.body));
  const dbUser = await User.findOne({ email: u.email }).select('+password');
  return { token: l.body.token, user: dbUser, creds: u };
}

test('setup: start replica set + app', async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.DB_URL = replset.getUri('cartly_phasea_test');
  process.env.JWT_SECRET = 'test-secret-phasea-1234567890';
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.NODE_ENV = 'test';
  app = require('../server');
  const connectDB = require('../middleware/DB');
  await connectDB();
  User = require('../models/userModel');
});

test('REGISTRATION: success, bcrypt hash, duplicate email/mobile, protected fields rejected', async () => {
  await mongoose.connection.db.dropDatabase();
  const u = makeUser(1);
  const res = await register(u);
  assert.equal(res.status, 201);
  assert.equal(res.body.success, true);
  assert.equal(res.body.user.email, u.email);
  assert.ok(!res.body.user.password);

  const db = await User.findOne({ email: u.email }).select('+password');
  assert.ok(db.password.startsWith('$2'));
  assert.notEqual(db.password, u.password);
  assert.equal(await bcrypt.compare(u.password, db.password), true);

  const dupEmail = await register({ ...makeUser(2), email: u.email, mobile_no: '7000000099' });
  assert.equal(dupEmail.status, 409);
  const dupMobile = await register({ ...makeUser(3), email: 'other3@example.com', mobile_no: u.mobile_no });
  assert.equal(dupMobile.status, 409);

  const roleTry = await register({ ...makeUser(4), role: 'admin' });
  assert.equal(roleTry.status, 400);
  const tvTry = await register({ ...makeUser(5), tokenVersion: 99 });
  assert.equal(tvTry.status, 400);
  const activeTry = await register({ ...makeUser(6), isActive: 'Banned' });
  assert.equal(activeTry.status, 400);
  const kycTry = await register({ ...makeUser(7), aadhar_kyc_status: true });
  assert.equal(kycTry.status, 400);
});

test('LOGIN: success, wrong password, nonexistent, banned, inactive', async () => {
  await mongoose.connection.db.dropDatabase();
  const u = makeUser(10);
  await register(u);

  const ok = await login(u.email, u.password);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.success, true);
  assert.ok(ok.body.token);
  assert.equal(ok.body.user.email, u.email);

  const badPass = await login(u.email, 'WrongPass123');
  assert.equal(badPass.status, 401);
  assert.match(badPass.body.message, /invalid credentials/i);

  const noUser = await login('missing@example.com', 'Password123');
  assert.equal(noUser.status, 401);

  await User.updateOne({ email: u.email }, { $set: { isActive: 'Banned' } });
  const banned = await login(u.email, u.password);
  assert.equal(banned.status, 403);

  await User.updateOne({ email: u.email }, { $set: { isActive: 'InActive' } });
  const inactive = await login(u.email, u.password);
  assert.equal(inactive.status, 403);
});

test('JWT: missing/malformed/invalid signature/expired/tokenVersion invalidation', async () => {
  await mongoose.connection.db.dropDatabase();
  const { token, user, creds } = await registerAndLogin(20, 'customer');

  const missing = await api().get('/user/me');
  assert.equal(missing.status, 401);

  const malformed = await api().get('/user/me').set('Authorization', 'Bearer not-a-jwt');
  assert.equal(malformed.status, 401);

  const badSig = jwt.sign({ id: user._id.toString(), role: 'customer', tokenVersion: user.tokenVersion || 0 }, 'wrong-secret', { expiresIn: '1h' });
  const invalidSig = await api().get('/user/me').set('Authorization', \`Bearer \${badSig}\`);
  assert.equal(invalidSig.status, 401);

  const expired = jwt.sign({ id: user._id.toString(), role: 'customer', tokenVersion: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: -10 });
  const expiredRes = await api().get('/user/me').set('Authorization', \`Bearer \${expired}\`);
  assert.equal(expiredRes.status, 401);

  // logout invalidates token (tokenVersion bump)
  const logout = await api().post('/user/logout').set('Authorization', \`Bearer \${token}\`);
  assert.equal(logout.status, 200);
  const afterLogout = await api().get('/user/me').set('Authorization', \`Bearer \${token}\`);
  assert.equal(afterLogout.status, 401);

  // password change invalidates old token
  const l2 = await login(creds.email, creds.password);
  const token2 = l2.body.token;
  const upd = await api().put(\`/user/\${user._id}\`).set('Authorization', \`Bearer \${token2}\`).send({ password: 'NewPassword123' });
  assert.equal(upd.status, 200);
  const oldAfterPw = await api().get('/user/me').set('Authorization', \`Bearer \${token2}\`);
  assert.equal(oldAfterPw.status, 401);
  const relogin = await login(creds.email, 'NewPassword123');
  assert.equal(relogin.status, 200);
});

test('AUTHORIZATION: customer/admin access controls and protected routes', async () => {
  await mongoose.connection.db.dropDatabase();
  const admin = await registerAndLogin(30, 'admin');
  const customer = await registerAndLogin(31, 'customer');

  const custMe = await api().get('/user/me').set('Authorization', \`Bearer \${customer.token}\`);
  assert.equal(custMe.status, 200);
  assert.equal(custMe.body.user.role, 'customer');

  const custAdminRoute = await api().get('/user').set('Authorization', \`Bearer \${customer.token}\`);
  assert.equal(custAdminRoute.status, 403);

  const adminRoute = await api().get('/user').set('Authorization', \`Bearer \${admin.token}\`);
  assert.equal(adminRoute.status, 200);
  assert.ok(Array.isArray(adminRoute.body.users));

  // customer cannot access another user's profile
  const otherProfile = await api().get(\`/user/\${admin.user._id}\`).set('Authorization', \`Bearer \${customer.token}\`);
  assert.equal(otherProfile.status, 403);

  // admin can access other user's profile
  const adminView = await api().get(\`/user/\${customer.user._id}\`).set('Authorization', \`Bearer \${admin.token}\`);
  assert.equal(adminView.status, 200);

  // missing auth
  const noAuth = await api().get('/user');
  assert.equal(noAuth.status, 401);

  // mass-assignment on update blocked
  const mass = await api().put(\`/user/\${customer.user._id}\`).set('Authorization', \`Bearer \${customer.token}\`).send({ role: 'admin' });
  assert.equal(mass.status, 400);
  const mass2 = await api().put(\`/user/\${customer.user._id}\`).set('Authorization', \`Bearer \${customer.token}\`).send({ tokenVersion: 99 });
  assert.equal(mass2.status, 400);
});

test('teardown', async () => {
  await mongoose.disconnect();
  if (replset) await replset.stop();
});

import test from 'node:test';
import assert from 'node:assert/strict';

class MemoryStorage {
  constructor() {
    this.values = new Map();
  }

  getItem(key) {
    return this.values.has(key) ? this.values.get(key) : null;
  }

  setItem(key, value) {
    this.values.set(key, String(value));
  }

  removeItem(key) {
    this.values.delete(key);
  }
}

globalThis.localStorage = new MemoryStorage();

const session = await import('../src/session.js');
const { apiRequest, ApiError } = await import('../src/services/api.js');
const auth = await import('../src/services/auth.js');

const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body
});

test('apiRequest injects the current bearer token', async () => {
  session.setSession('token-123', { _id: 'user-1' });
  let captured;

  globalThis.fetch = async (url, options) => {
    captured = { url, options };
    return response({ success: true, user: { _id: 'user-1' } });
  };

  const data = await apiRequest('/user/me');

  assert.equal(data.success, true);
  assert.equal(captured.url, '/user/me');
  assert.equal(captured.options.headers.Authorization, 'Bearer token-123');
});

test('apiRequest surfaces backend validation messages', async () => {
  session.clearSession();
  globalThis.fetch = async () => response({
    success: false,
    message: 'Validation failed',
    errors: [{ field: 'email', message: 'Invalid email' }]
  }, 400);

  await assert.rejects(
    () => apiRequest('/user/login', { method: 'POST', auth: false, body: '{}' }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 400);
      assert.equal(error.message, 'Invalid email');
      return true;
    }
  );
});

test('apiRequest clears invalid sessions on 401', async () => {
  session.setSession('expired-token', { _id: 'user-1' });
  globalThis.fetch = async () => response({ success: false, message: 'Token expired' }, 401);

  await assert.rejects(() => apiRequest('/user/me'));
  assert.equal(session.getToken(), '');
  assert.equal(session.getUser(), null);
});

test('auth.loginUser posts credentials without an existing bearer token', async () => {
  session.setSession('old-token', { _id: 'old-user' });
  let captured;

  globalThis.fetch = async (url, options) => {
    captured = { url, options };
    return response({ success: true, token: 'new-token', user: { _id: 'new-user' } });
  };

  const result = await auth.loginUser({ email: 'buyer@example.com', password: 'Passw0rd' });

  assert.equal(result.token, 'new-token');
  assert.equal(captured.url, '/user/login');
  assert.equal(captured.options.headers.Authorization, undefined);
  assert.deepEqual(JSON.parse(captured.options.body), {
    email: 'buyer@example.com',
    password: 'Passw0rd'
  });
});

test('session persists across module reads', () => {
  session.setSession('saved-token', { _id: 'saved-user' });
  assert.equal(session.getToken(), 'saved-token');
  assert.equal(session.getUser()._id, 'saved-user');
  assert.equal(session.isAuthenticated(), true);

  session.clearSession();
  assert.equal(session.getToken(), '');
  assert.equal(session.getUser(), null);
  assert.equal(session.isAuthenticated(), false);
});

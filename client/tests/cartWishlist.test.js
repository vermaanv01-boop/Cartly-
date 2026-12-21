import test from 'node:test';
import assert from 'node:assert/strict';

const session = await import('../src/session.js');
const cart = await import('../src/services/cart.js');
const wishlist = await import('../src/services/wishlist.js');

session.setSession('cart-token', { _id: 'user-1' });

const response = (body) => ({
  ok: true,
  status: 200,
  json: async () => body
});

const captureFetch = (body = { success: true }) => {
  const captured = {};
  globalThis.fetch = async (url, options) => {
    captured.url = url;
    captured.options = options;
    return response(body);
  };
  return captured;
};

test('cart service uses authenticated routes and server-controlled fields', async () => {
  const view = captureFetch({ success: true, cart: { items: [] } });
  await cart.getCart();
  assert.equal(view.url, '/cart');
  assert.equal(view.options.headers.Authorization, 'Bearer cart-token');

  const add = captureFetch();
  await cart.addToCart('SKU-1', 2);
  assert.equal(add.url, '/cart/add');
  assert.equal(add.options.method, 'POST');
  assert.deepEqual(JSON.parse(add.options.body), { product_code: 'SKU-1', quantity: 2 });

  const update = captureFetch();
  await cart.updateCartItem('SKU-1', 3);
  assert.equal(update.url, '/cart/update');
  assert.equal(update.options.method, 'PUT');

  const remove = captureFetch();
  await cart.removeCartItem('SKU-1');
  assert.equal(remove.url, '/cart/remove');
  assert.equal(remove.options.method, 'DELETE');
  assert.deepEqual(JSON.parse(remove.options.body), { product_code: 'SKU-1' });

  const clear = captureFetch();
  await cart.clearCart();
  assert.equal(clear.url, '/cart/clear');
  assert.equal(clear.options.method, 'DELETE');
});

test('wishlist service uses product_code and encoded product ids', async () => {
  const get = captureFetch({ success: true, wishlist: { products: [] } });
  await wishlist.getWishlist();
  assert.equal(get.url, '/wishlist');

  const add = captureFetch();
  await wishlist.addToWishlist('SKU/1');
  assert.equal(add.url, '/wishlist/add');
  assert.deepEqual(JSON.parse(add.options.body), { product_code: 'SKU/1' });

  const remove = captureFetch();
  await wishlist.removeFromWishlist('653a1b2c3d4e5f60718293a4');
  assert.equal(remove.url, '/wishlist/remove/653a1b2c3d4e5f60718293a4');
  assert.equal(remove.options.method, 'DELETE');

  const clear = captureFetch();
  await wishlist.clearWishlist();
  assert.equal(clear.url, '/wishlist/clear');
  assert.equal(clear.options.method, 'DELETE');
});

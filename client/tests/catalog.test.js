import test from 'node:test';
import assert from 'node:assert/strict';

const response = (body) => ({
  ok: true,
  status: 200,
  json: async () => body
});

const catalog = await import('../src/services/catalog.js');

test('getProducts sends allowed catalog filters', async () => {
  let captured;
  globalThis.fetch = async (url) => {
    captured = url;
    return response({ success: true, products: [], pagination: { page: 2, limit: 12, total: 0, pages: 0 } });
  };

  const data = await catalog.getProducts({
    search: 'blue shoes',
    category: 'cat-1',
    page: 2,
    limit: 12,
    sort: 'price_asc',
    inStock: 'true',
    minPrice: '10',
    maxPrice: '99'
  });

  assert.equal(data.success, true);
  assert.equal(captured, '/product?search=blue+shoes&category=cat-1&page=2&limit=12&sort=price_asc&inStock=true&minPrice=10&maxPrice=99');
});

test('getProductByCode encodes product codes', async () => {
  let captured;
  globalThis.fetch = async (url) => {
    captured = url;
    return response({ success: true, product: { product_code: 'SKU/1' } });
  };

  const data = await catalog.getProductByCode('SKU/1');

  assert.equal(data.product.product_code, 'SKU/1');
  assert.equal(captured, '/product/find/SKU%2F1');
});

test('getRelatedProducts encodes codes and limits results', async () => {
  let captured;
  globalThis.fetch = async (url) => {
    captured = url;
    return response({ success: true, products: [] });
  };

  await catalog.getRelatedProducts('SKU/1', 5);

  assert.equal(captured, '/product/SKU%2F1/related?limit=5');
});

test('getCategories calls the category route', async () => {
  let captured;
  globalThis.fetch = async (url) => {
    captured = url;
    return response({ success: true, categories: [] });
  };

  await catalog.getCategories();

  assert.equal(captured, '/category');
});

import { getCategories, getProducts } from '../services/catalog.js';
import { escapeHtml, formatPrice, safeImageUrl, setStatus } from '../ui.js';

const sortOptions = [
  ['newest', 'Newest'],
  ['price_asc', 'Price: low to high'],
  ['price_desc', 'Price: high to low'],
  ['name_asc', 'Name: A to Z'],
  ['name_desc', 'Name: Z to A'],
  ['popularity', 'Popularity'],
  ['rating', 'Rating']
];

const toQuery = (values) => {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') params.set(key, String(value));
  });
  return params.toString();
};

const productCard = (product) => {
  const href = `#/product/${encodeURIComponent(product.product_code)}`;
  const image = safeImageUrl((product.images || [])[0]);
  const stockClass = product.stock > 0 ? 'success' : 'error';
  const stockText = product.stock > 0 ? `${product.stock} in stock` : 'Out of stock';
  const categoryName = product.categoryRef?.name || product.category || 'Uncategorized';

  return `
    <article class="product-card">
      <a class="product-image-link" href="${href}" aria-label="View ${escapeHtml(product.name)}">
        ${image
          ? `<img class="product-image" src="${escapeHtml(image)}" alt="${escapeHtml(product.name)}" loading="lazy" />`
          : '<div class="product-image placeholder" aria-hidden="true">No image</div>'}
      </a>
      <div class="product-body">
        <p class="product-code">${escapeHtml(categoryName)}</p>
        <h3><a href="${href}">${escapeHtml(product.name)}</a></h3>
        <p class="muted product-description">${escapeHtml(product.description || '')}</p>
        <div class="product-meta">
          <strong>${formatPrice(product.price)}</strong>
          <span class="pill ${stockClass}">${stockText}</span>
        </div>
        <a class="button small" href="${href}">View details</a>
      </div>
    </article>
  `;
};

const skeletonCards = (count = 8) => `
  <div class="product-grid" aria-hidden="true">
    ${Array.from({ length: count }).map(() => `
      <div class="product-card skeleton-card">
        <div class="skeleton skeleton-image"></div>
        <div class="product-body">
          <div class="skeleton skeleton-line short"></div>
          <div class="skeleton skeleton-line"></div>
          <div class="skeleton skeleton-line"></div>
          <div class="skeleton skeleton-line short"></div>
        </div>
      </div>
    `).join('')}
  </div>
`;

export async function renderProductsPage(root, { params, navigate }) {
  const state = { ...params };
  const selectedSort = state.sort || 'newest';

  root.innerHTML = `
    <section class="card">
      <div class="page-header">
        <div>
          <h1>Products</h1>
          <p class="muted">Browse the Cartly catalogue.</p>
        </div>
      </div>
      <form class="filter-form" novalidate>
        <label>
          Search
          <input name="search" value="${escapeHtml(state.search || '')}" maxlength="100" placeholder="Name, description or code" />
        </label>
        <label>
          Category
          <select name="category"><option value="">All categories</option></select>
        </label>
        <label>
          Sort
          <select name="sort">
            ${sortOptions.map(([value, label]) => `<option value="${value}"${selectedSort === value ? ' selected' : ''}>${label}</option>`).join('')}
          </select>
        </label>
        <label>
          Min price
          <input name="minPrice" type="number" min="0" step="0.01" value="${escapeHtml(state.minPrice || '')}" />
        </label>
        <label>
          Max price
          <input name="maxPrice" type="number" min="0" step="0.01" value="${escapeHtml(state.maxPrice || '')}" />
        </label>
        <label class="checkbox-label">
          <input name="inStock" type="checkbox"${state.inStock === 'true' ? ' checked' : ''} />
          In stock only
        </label>
        <div class="actions">
          <button type="submit" class="button">Apply filters</button>
          <button type="button" class="button secondary" data-action="clear">Clear</button>
        </div>
      </form>
      <div class="status-message info" role="status" aria-live="polite">Loading catalog...</div>
      <div class="product-results"></div>
      <div class="pagination"></div>
    </section>
  `;

  const form = root.querySelector('form');
  const status = root.querySelector('.status-message');
  const results = root.querySelector('.product-results');
  const pagination = root.querySelector('.pagination');
  const categorySelect = form.querySelector('[name="category"]');

  try {
    const { categories } = await getCategories();
    const active = (Array.isArray(categories) ? categories : []).filter((category) => category && category.isActive !== false);
    categorySelect.insertAdjacentHTML('beforeend', active.map((category) => (
      `<option value="${escapeHtml(category._id)}"${state.category === category._id ? ' selected' : ''}>${escapeHtml(category.name)}</option>`
    )).join(''));
  } catch (_) {
    setStatus(status, 'info', 'Category filter unavailable; loading products...');
  }

  const load = async () => {
    setStatus(status, 'info', 'Loading products...');
    results.innerHTML = skeletonCards();
    pagination.innerHTML = '';

    try {
      const data = await getProducts(state);
      const products = Array.isArray(data.products) ? data.products : [];
      const pageInfo = data.pagination || { page: 1, pages: 1, total: products.length, limit: products.length || 20 };

      if (!products.length) {
        results.innerHTML = '<div class="state-message info" role="status">No products match these filters. Try clearing filters or a different search.</div>';
      } else {
        results.innerHTML = `<div class="product-grid">${products.map(productCard).join('')}</div>`;
      }

      setStatus(status, 'success', `${pageInfo.total} product${pageInfo.total === 1 ? '' : 's'} found.`);
      pagination.innerHTML = `
        <div class="pagination-info">Page ${pageInfo.page} of ${Math.max(1, pageInfo.pages || 1)}</div>
        <div class="actions">
          <button type="button" class="button secondary small" data-page="${pageInfo.page - 1}"${pageInfo.page <= 1 ? ' disabled' : ''}>Previous</button>
          <button type="button" class="button secondary small" data-page="${pageInfo.page + 1}"${pageInfo.pages && pageInfo.page >= pageInfo.pages ? ' disabled' : ''}>Next</button>
        </div>
      `;
      state.page = String(pageInfo.page);
    } catch (error) {
      results.innerHTML = `<div class="state-message error" role="alert">${escapeHtml(error && error.message ? error.message : 'Unable to load products')}</div>`;
      pagination.innerHTML = '';
      setStatus(status, 'error', 'Could not load products.');
    }
  };

  const goWithState = () => {
    const query = toQuery(state);
    navigate(`/products${query ? `?${query}` : ''}`);
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form).entries());
    const min = values.minPrice === '' ? null : Number(values.minPrice);
    const max = values.maxPrice === '' ? null : Number(values.maxPrice);
    if ((min !== null && (Number.isNaN(min) || min < 0)) || (max !== null && (Number.isNaN(max) || max < 0))) {
      setStatus(status, 'error', 'Price filters must be valid non-negative numbers.');
      return;
    }
    if (min !== null && max !== null && min > max) {
      setStatus(status, 'error', 'Min price cannot be greater than max price.');
      return;
    }
    ['search', 'category', 'sort', 'minPrice', 'maxPrice', 'inStock', 'page'].forEach((key) => delete state[key]);
    Object.assign(state, values);
    state.page = '1';
    goWithState();
  });

  form.querySelector('[data-action="clear"]').addEventListener('click', () => {
    Object.keys(state).forEach((key) => delete state[key]);
    goWithState();
  });

  pagination.addEventListener('click', (event) => {
    const button = event.target.closest('[data-page]');
    if (!button || button.disabled) return;
    state.page = button.dataset.page;
    goWithState();
  });

  await load();
}

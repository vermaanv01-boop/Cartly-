import { addToCart } from '../services/cart.js';
import { clearWishlist, getWishlist, removeFromWishlist } from '../services/wishlist.js';
import { escapeHtml, formatPrice, safeImageUrl, setStatus } from '../ui.js';

export async function renderWishlistPage(root) {
  root.innerHTML = `
    <section class="card">
      <div class="page-header">
        <div>
          <h1>Your wishlist</h1>
          <p class="muted">Save products and move them to cart when you're ready.</p>
        </div>
      </div>
      <div class="status-message info" role="status" aria-live="polite">Loading wishlist...</div>
      <div class="wishlist-content"></div>
    </section>
  `;

  const status = root.querySelector('.status-message');
  const content = root.querySelector('.wishlist-content');
  let products = [];
  let busy = false;

  const notifyCartChanged = () => {
    if (globalThis.window) globalThis.window.dispatchEvent(new CustomEvent('cartly:cart-changed'));
  };

  const render = () => {
    if (!products.length) {
      content.innerHTML = `
        <div class="state-message info">Your wishlist is empty.</div>
        <div class="actions"><a class="button" href="#/products">Browse products</a></div>
      `;
      return;
    }

    content.innerHTML = `
      <div class="product-grid">
        ${products.map((product) => {
          const href = `#/product/${encodeURIComponent(product.product_code || '')}`;
          const image = safeImageUrl((product.images || [])[0]);
          const stock = Number(product.stock) || 0;
          const outOfStock = stock <= 0;
          const stockClass = outOfStock ? 'error' : 'success';
          const stockText = outOfStock ? 'Out of stock' : `${stock} in stock`;
          return `
            <article class="product-card">
              <a class="product-image-link" href="${href}" aria-label="View ${escapeHtml(product.name || 'product')}">
                ${image
                  ? `<img class="product-image" src="${escapeHtml(image)}" alt="${escapeHtml(product.name || 'Product')}" loading="lazy" />`
                  : '<div class="product-image placeholder" aria-hidden="true">No image</div>'}
              </a>
              <div class="product-body">
                <p class="product-code">${escapeHtml(product.categoryRef?.name || product.category || 'Saved item')}</p>
                <h3><a href="${href}">${escapeHtml(product.name || 'Product')}</a></h3>
                <div class="product-meta">
                  <strong>${formatPrice(product.price)}</strong>
                  <span class="pill ${stockClass}">${stockText}</span>
                </div>
                <div class="actions">
                  <button type="button" class="button small" data-action="cart" data-code="${escapeHtml(product.product_code || '')}" ${outOfStock ? 'disabled' : ''}>${outOfStock ? 'Unavailable' : 'Move to cart'}</button>
                  <button type="button" class="button secondary small" data-action="remove" data-id="${escapeHtml(product._id || '')}">Remove</button>
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
      <div class="cart-summary">
        <p class="muted">${products.length} saved item${products.length === 1 ? '' : 's'}</p>
        <button type="button" class="button secondary" data-action="clear">Clear wishlist</button>
      </div>
    `;
  };

  const setBusy = (value) => {
    busy = value;
    content.querySelectorAll('button').forEach((button) => {
      button.disabled = value;
    });
  };

  const load = async () => {
    const result = await getWishlist();
    products = Array.isArray(result.wishlist?.products) ? result.wishlist.products : [];
    render();
    return products;
  };

  try {
    await load();
    setStatus(status, 'success', products.length ? 'Wishlist loaded.' : 'Your wishlist is empty.');
  } catch (error) {
    content.innerHTML = '<div class="state-message error" role="alert">Unable to load wishlist.</div>';
    setStatus(status, 'error', error && error.message ? error.message : 'Unable to load wishlist');
    return;
  }

  content.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button || busy) return;

    const action = button.dataset.action;
    if (action === 'clear' && !globalThis.confirm('Clear all items from your wishlist?')) return;

    setBusy(true);
    try {
      if (action === 'cart') {
        await addToCart(button.dataset.code, 1);
        notifyCartChanged();
        setStatus(status, 'success', 'Added to cart.');
        render();
        return;
      }
      if (action === 'remove') {
        await removeFromWishlist(button.dataset.id);
      } else if (action === 'clear') {
        await clearWishlist();
      } else {
        setBusy(false);
        return;
      }

      await load();
      setStatus(status, 'success', action === 'clear' ? 'Wishlist cleared.' : 'Removed from wishlist.');
    } catch (error) {
      setStatus(status, 'error', error && error.message ? error.message : 'Unable to update wishlist');
      try { await load(); } catch (_) { /* keep current message */ }
    } finally {
      if (content.isConnected) setBusy(false);
    }
  });
}

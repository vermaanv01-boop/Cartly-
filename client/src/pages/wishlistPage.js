import { addToCart } from '../services/cart.js';
import { clearWishlist, getWishlist, removeFromWishlist } from '../services/wishlist.js';
import { escapeHtml, formatPrice, safeImageUrl, setStatus } from '../ui.js';

export async function renderWishlistPage(root) {
  root.innerHTML = `
    <section class="card">
      <h1>Your wishlist</h1>
      <div class="status-message info" role="status" aria-live="polite">Loading wishlist…</div>
      <div class="wishlist-content"></div>
    </section>
  `;

  const status = root.querySelector('.status-message');
  const content = root.querySelector('.wishlist-content');
  let products = [];
  let busy = false;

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
          return `
            <article class="product-card">
              <a class="product-image-link" href="${href}">
                ${image
                  ? `<img class="product-image" src="${escapeHtml(image)}" alt="${escapeHtml(product.name)}" />`
                  : '<div class="product-image placeholder">No image</div>'}
              </a>
              <div class="product-body">
                <h3><a href="${href}">${escapeHtml(product.name)}</a></h3>
                <strong>${formatPrice(product.price)}</strong>
                <div class="actions">
                  <button type="button" class="button small" data-action="cart" data-code="${escapeHtml(product.product_code || '')}">Add to cart</button>
                  <button type="button" class="button secondary small" data-action="remove" data-id="${escapeHtml(product._id || '')}">Remove</button>
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
      <div class="cart-summary"><button type="button" class="button secondary" data-action="clear">Clear wishlist</button></div>
    `;
  };

  const setBusy = (value) => {
    busy = value;
    content.querySelectorAll('button').forEach((button) => {
      button.disabled = value;
    });
  };

  try {
    const result = await getWishlist();
    products = Array.isArray(result.wishlist?.products) ? result.wishlist.products : [];
    render();
    setStatus(status, 'success', products.length ? 'Wishlist loaded.' : 'Your wishlist is empty.');
  } catch (error) {
    content.innerHTML = '<div class="state-message error">Unable to load wishlist.</div>';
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
      let result;
      if (action === 'cart') {
        await addToCart(button.dataset.code, 1);
        setStatus(status, 'success', 'Added to cart.');
        render();
        return;
      }
      if (action === 'remove') {
        result = await removeFromWishlist(button.dataset.id);
      } else if (action === 'clear') {
        result = await clearWishlist();
      }

      products = Array.isArray(result?.wishlist?.products) ? result.wishlist.products : [];
      render();
      setStatus(status, 'success', action === 'clear' ? 'Wishlist cleared.' : 'Wishlist updated.');
    } catch (error) {
      setStatus(status, 'error', error && error.message ? error.message : 'Unable to update wishlist');
    } finally {
      setBusy(false);
    }
  });
}

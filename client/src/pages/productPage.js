import { addToCart } from '../services/cart.js';
import { getProductByCode, getRelatedProducts } from '../services/catalog.js';
import { addToWishlist, getWishlist, removeFromWishlist } from '../services/wishlist.js';
import { isAuthenticated } from '../session.js';
import { escapeHtml, formatPrice, safeImageUrl, setStatus } from '../ui.js';

const relatedCard = (product) => {
  const href = `#/product/${encodeURIComponent(product.product_code)}`;
  const image = safeImageUrl((product.images || [])[0]);

  return `
    <article class="product-card compact">
      <a class="product-image-link" href="${href}">
        ${image
          ? `<img class="product-image" src="${escapeHtml(image)}" alt="${escapeHtml(product.name)}" />`
          : '<div class="product-image placeholder">No image</div>'}
      </a>
      <div class="product-body">
        <h3><a href="${href}">${escapeHtml(product.name)}</a></h3>
        <strong>${formatPrice(product.price)}</strong>
      </div>
    </article>
  `;
};

export async function renderProductPage(root, { params }) {
  const productCode = params.product_code;

  root.innerHTML = `
    <section class="card product-detail">
      <div class="status-message info" role="status" aria-live="polite">Loading product…</div>
      <div class="product-detail-content"></div>
    </section>
  `;

  const status = root.querySelector('.status-message');
  const content = root.querySelector('.product-detail-content');

  if (!productCode) {
    setStatus(status, 'error', 'Missing product code');
    return;
  }

  try {
    const { product } = await getProductByCode(productCode);

    const image = safeImageUrl((product.images || [])[0]);
    const stockClass = product.stock > 0 ? 'success' : 'error';
    const stockText = product.stock > 0 ? `${product.stock} available` : 'Out of stock';

    content.innerHTML = `
      <div class="product-detail-grid">
        <div>
          ${image
            ? `<img class="product-detail-image" src="${escapeHtml(image)}" alt="${escapeHtml(product.name)}" />`
            : '<div class="product-detail-image placeholder">No image available</div>'}
        </div>
        <div class="product-info">
          <p class="product-code">${escapeHtml(product.product_code)}</p>
          <h1>${escapeHtml(product.name)}</h1>
          <p class="muted">${escapeHtml(product.categoryRef?.name || product.category || '')}</p>
          <p>${escapeHtml(product.description)}</p>
          <div class="product-meta">
            <strong>${formatPrice(product.price)}</strong>
            <span class="pill ${stockClass}">${stockText}</span>
          </div>
          <a class="button" href="#/products">Continue shopping</a>
          ${isAuthenticated()
            ? `<div class="product-actions">
                 <input class="quantity-input" type="number" min="1" max="${Number(product.stock) || 1}" value="1" aria-label="Quantity" />
                 <button type="button" class="button" data-action="add-cart" ${product.stock <= 0 ? 'disabled' : ''}>Add to cart</button>
                 <button type="button" class="button secondary" data-action="wishlist">Wishlist</button>
               </div>`
            : `<div class="actions">
                 <a class="button secondary" href="#/login?next=${encodeURIComponent(`/product/${productCode}`)}">Sign in to buy</a>
               </div>`}
        </div>
      </div>
      <div class="related-products">
        <h2>Related products</h2>
        <div class="related-content"><div class="state-message info">Loading related products…</div></div>
      </div>
    </section>
  `;

  setStatus(status, 'success', 'Product loaded.');

  if (isAuthenticated()) {
    const cartButton = content.querySelector('[data-action="add-cart"]');
    const wishlistButton = content.querySelector('[data-action="wishlist"]');
    const quantityInput = content.querySelector('.quantity-input');
    const canBuy = Number(product.stock) > 0;
    const idOf = (entry) => (typeof entry === 'string' ? entry : entry && entry._id);
    let inWishlist = false;
    let wishlistProductId = '';
    let actionBusy = false;

    const updateWishlistButton = () => {
      if (wishlistButton) wishlistButton.textContent = inWishlist ? 'Remove from wishlist' : 'Add to wishlist';
    };

    const setActionBusy = (value, busyLabel = '') => {
      actionBusy = value;
      [cartButton, wishlistButton, quantityInput].forEach((field) => {
        if (field) field.disabled = value || (field === cartButton && !canBuy);
      });
      if (cartButton) cartButton.textContent = value && busyLabel ? busyLabel : 'Add to cart';
      if (wishlistButton && value && busyLabel) wishlistButton.textContent = 'Working…';
      if (wishlistButton && !value) updateWishlistButton();
    };

    try {
      const { wishlist } = await getWishlist();
      const found = (wishlist.products || []).find((entry) => String(idOf(entry)) === String(product._id));
      inWishlist = Boolean(found);
      wishlistProductId = found ? String(idOf(found)) : '';
    } catch (_) {
      inWishlist = false;
    }
    updateWishlistButton();

    if (cartButton) {
      cartButton.addEventListener('click', async () => {
        if (actionBusy || !canBuy) return;
        const quantity = Number(quantityInput && quantityInput.value);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
          setStatus(status, 'error', 'Quantity must be between 1 and 1000');
          return;
        }
        if (quantity > Number(product.stock)) {
          setStatus(status, 'error', `Only ${product.stock} available`);
          return;
        }

        setActionBusy(true, 'Adding…');
        setStatus(status, 'info', 'Adding to cart…');
        try {
          await addToCart(product.product_code, quantity);
          setStatus(status, 'success', 'Added to cart.');
        } catch (error) {
          setStatus(status, 'error', error && error.message ? error.message : 'Unable to add to cart');
        } finally {
          setActionBusy(false);
        }
      });
    }

    if (wishlistButton) {
      wishlistButton.addEventListener('click', async () => {
        if (actionBusy) return;
        setActionBusy(true, 'Saving…');
        setStatus(status, 'info', inWishlist ? 'Removing from wishlist…' : 'Adding to wishlist…');

        try {
          if (inWishlist) {
            await removeFromWishlist(wishlistProductId);
            inWishlist = false;
            wishlistProductId = '';
            setStatus(status, 'success', 'Removed from wishlist.');
          } else {
            const result = await addToWishlist(product.product_code);
            const found = ((result.wishlist && result.wishlist.products) || []).find(
              (entry) => String(idOf(entry)) === String(product._id)
            );
            inWishlist = true;
            wishlistProductId = found ? String(idOf(found)) : '';
            setStatus(status, 'success', 'Added to wishlist.');
          }
          updateWishlistButton();
        } catch (error) {
          setStatus(status, 'error', error && error.message ? error.message : 'Unable to update wishlist');
        } finally {
          setActionBusy(false);
        }
      });
    }
  }

  const relatedRoot = content.querySelector('.related-content');
  try {
    const { products } = await getRelatedProducts(productCode);
    relatedRoot.innerHTML = products.length
      ? `<div class="product-grid">${products.map(relatedCard).join('')}</div>`
      : '<div class="state-message info">No related products available.</div>';
  } catch (error) {
    relatedRoot.innerHTML = `<div class="state-message error">${escapeHtml(error && error.message ? error.message : 'Unable to load related products')}</div>`;
  }
  } catch (error) {
    setStatus(status, 'error', error && error.message ? error.message : 'Unable to load product');
  }
}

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
      <div class="status-message info" role="status" aria-live="polite">Loading product...</div>
      <div class="product-detail-content" aria-busy="true">
        <div class="product-detail-grid">
          <div class="skeleton skeleton-detail-image"></div>
          <div class="product-info">
            <div class="skeleton skeleton-line short"></div>
            <div class="skeleton skeleton-line"></div>
            <div class="skeleton skeleton-line"></div>
            <div class="skeleton skeleton-line short"></div>
          </div>
        </div>
      </div>
    </section>
  `;

  const status = root.querySelector('.status-message');
  const content = root.querySelector('.product-detail-content');

  if (!productCode) {
    content.innerHTML = '<div class="state-message error" role="alert">Missing product code.</div>';
    setStatus(status, 'error', 'Missing product code');
    return;
  }

  try {
    const { product } = await getProductByCode(productCode);
    if (!product || product.isActive === false) {
      throw { status: 404, message: 'Product not found' };
    }

    const images = (Array.isArray(product.images) ? product.images : []).map(safeImageUrl).filter(Boolean);
    const mainImage = images[0] || '';
    const stock = Number(product.stock) || 0;
    const stockClass = stock > 0 ? 'success' : 'error';
    const stockText = stock > 0 ? `${stock} available` : 'Out of stock';
    const categoryName = product.categoryRef?.name || product.category || 'Uncategorized';

    content.innerHTML = `
      <div class="product-detail-grid">
        <div>
          ${mainImage
            ? `<img class="product-detail-image" src="${escapeHtml(mainImage)}" alt="${escapeHtml(product.name)}" />`
            : '<div class="product-detail-image placeholder">No image available</div>'}
          ${images.length > 1 ? `
            <div class="product-thumbs" aria-label="Product images">
              ${images.map((img, index) => `
                <button type="button" class="thumb-button${index === 0 ? ' active' : ''}" data-image="${escapeHtml(img)}" aria-label="Show image ${index + 1}">
                  <img src="${escapeHtml(img)}" alt="" loading="lazy" />
                </button>
              `).join('')}
            </div>
          ` : ''}
        </div>
        <div class="product-info">
          <p class="product-code">${escapeHtml(product.product_code || '')}</p>
          <h1>${escapeHtml(product.name || 'Product')}</h1>
          <p class="muted">${escapeHtml(categoryName)}</p>
          <p>${escapeHtml(product.description || 'No description available.')}</p>
          <div class="product-meta">
            <strong>${formatPrice(product.price)}</strong>
            <span class="pill ${stockClass}">${stockText}</span>
          </div>
          <div class="actions">
            <a class="button secondary" href="#/products">Continue shopping</a>
          </div>
          ${isAuthenticated()
            ? `<div class="product-actions">
                 <label class="quantity-label">Quantity
                   <input class="quantity-input" type="number" min="1" max="${Math.max(1, stock)}" value="1" aria-label="Quantity" ${stock <= 0 ? 'disabled' : ''} />
                 </label>
                 <button type="button" class="button" data-action="add-cart" ${stock <= 0 ? 'disabled' : ''}>Add to cart</button>
                 <button type="button" class="button secondary" data-action="wishlist">Wishlist</button>
               </div>
               ${stock <= 0 ? '<p class="muted">This item is currently out of stock.</p>' : ''}`
            : `<div class="actions">
                 <a class="button" href="#/login?next=${encodeURIComponent(`/product/${productCode}`)}">Sign in to buy</a>
               </div>`}
        </div>
      </div>
      <div class="related-products">
        <h2>Related products</h2>
        <div class="related-content"><div class="state-message info" role="status">Loading related products...</div></div>
      </div>
    `;
    content.setAttribute('aria-busy', 'false');

    setStatus(status, 'success', 'Product loaded.');

  if (isAuthenticated()) {
    const cartButton = content.querySelector('[data-action="add-cart"]');
    const wishlistButton = content.querySelector('[data-action="wishlist"]');
    const quantityInput = content.querySelector('.quantity-input');
    const canBuy = stock > 0;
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
      if (wishlistButton && value && busyLabel) wishlistButton.textContent = 'Working...';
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
        if (quantity > stock) {
          setStatus(status, 'error', `Only ${stock} available`);
          return;
        }

        setActionBusy(true, 'Adding...');
        setStatus(status, 'info', 'Adding to cart...');
        try {
          await addToCart(product.product_code, quantity);
          if (globalThis.window) globalThis.window.dispatchEvent(new CustomEvent('cartly:cart-changed'));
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
        setActionBusy(true, 'Saving...');
        setStatus(status, 'info', inWishlist ? 'Removing from wishlist...' : 'Adding to wishlist...');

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

  const mainImageEl = content.querySelector('.product-detail-image');
  content.querySelectorAll('[data-image]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!mainImageEl) return;
      const next = button.getAttribute('data-image');
      if (!next) return;
      mainImageEl.setAttribute('src', next);
      content.querySelectorAll('[data-image]').forEach((el) => el.classList.remove('active'));
      button.classList.add('active');
    });
  });

  const relatedRoot = content.querySelector('.related-content');
  try {
    const { products } = await getRelatedProducts(productCode);
    const list = (Array.isArray(products) ? products : []).filter((p) => p && p.product_code && p.product_code !== productCode);
    relatedRoot.innerHTML = list.length
      ? `<div class="product-grid">${list.map(relatedCard).join('')}</div>`
      : '<div class="state-message info">No related products available.</div>';
  } catch (error) {
    relatedRoot.innerHTML = `<div class="state-message error" role="alert">${escapeHtml(error && error.message ? error.message : 'Unable to load related products')}</div>`;
  }
  } catch (error) {
    const message = error && error.status === 404 ? 'Product not found or unavailable.' : (error && error.message ? error.message : 'Unable to load product');
    content.innerHTML = `
      <div class="state-message error" role="alert">${escapeHtml(message)}</div>
      <div class="actions"><a class="button secondary" href="#/products">Back to products</a></div>
    `;
    content.setAttribute('aria-busy', 'false');
    setStatus(status, 'error', message);
  }
}

import { escapeHtml } from '../ui.js';

export function renderNotFoundPage(root, location) {
  root.innerHTML = `
    <section class="card">
      <h1>Page not found</h1>
      <p class="muted">No route matches <code>${escapeHtml(location.path)}</code>.</p>
      <a class="button" href="#/">Back home</a>
    </section>
  `;
}

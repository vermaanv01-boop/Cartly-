export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

export function setStatus(element, kind, text) {
  if (!element) return;
  element.className = `status-message ${kind}`;
  element.textContent = text;
}

export function getFormValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

export function formatDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
}

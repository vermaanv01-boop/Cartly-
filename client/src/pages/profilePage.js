import { getCurrentUser } from '../services/auth.js';
import { clearSession, getSession, setUser } from '../session.js';
import { escapeHtml, setStatus } from '../ui.js';

const field = (label, value) => `
  <div class="profile-row">
    <dt>${escapeHtml(label)}</dt>
    <dd>${escapeHtml(value || '-')}</dd>
  </div>
`;

const formatAddress = (address) => {
  if (!address || typeof address !== 'object') return '-';
  const parts = [address.address_line_1, address.address_line_2, address.area, address.city, address.state, address.pincode, address.nation]
    .map((part) => (part === undefined || part === null ? '' : String(part).trim()))
    .filter(Boolean);
  return parts.length ? parts.join(', ') : '-';
};

export async function renderProfilePage(root, { navigate }) {
  const session = getSession();
  root.innerHTML = `
    <section class="card profile-card">
      <h1>Your profile</h1>
      <p class="muted">Your account details are loaded from the Cartly backend.</p>
      <div class="status-message info" role="status" aria-live="polite">Loading profile...</div>
      <div class="profile-content"></div>
    </section>
  `;

  const status = root.querySelector('.status-message');
  const content = root.querySelector('.profile-content');

  try {
    const result = await getCurrentUser();
    const user = result.user || session.user;
    if (user) setUser(user);

    content.innerHTML = `
      <dl class="profile-grid">
        ${field('Full name', user?.full_name)}
        ${field('Email', user?.email)}
        ${field('Mobile number', user?.mobile_no)}
        ${field('Role', user?.role)}
        ${field('Account status', user?.isActive)}
        ${field('KYC status', user?.aadhar_kyc_status ? 'Verified' : 'Not verified')}
        ${field('Address', formatAddress(user?.address))}
      </dl>
      <div class="actions">
        <a class="button secondary" href="#/products">Browse products</a>
      </div>
    `;
    setStatus(status, 'success', 'Profile loaded.');
  } catch (error) {
    if (error && error.status === 401) {
      clearSession();
      setStatus(status, 'error', 'Your session has expired. Please sign in again.');
      setTimeout(() => navigate('/login?next=%2Fprofile'), 300);
      return;
    }
    content.innerHTML = '<div class="state-message error" role="alert">Unable to load profile.</div>';
    setStatus(status, 'error', error && error.message ? error.message : 'Unable to load profile');
  }
}

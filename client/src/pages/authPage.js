import { loginUser, registerUser } from '../services/auth.js';
import { setSession } from '../session.js';
import { getFormValues, setStatus } from '../ui.js';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const mobilePattern = /^[0-9]{10,15}$/;

const safeNextPath = (value, fallback = '/') => {
  const next = String(value || '').trim();
  if (!next.startsWith('/') || next.startsWith('//')) return fallback;
  return next;
};

const validateLogin = (values) => {
  if (!emailPattern.test(values.email || '')) return 'Enter a valid email address';
  if (!values.password) return 'Enter your password';
  return '';
};

const validateRegister = (values) => {
  if (!values.full_name || values.full_name.trim().length < 2 || values.full_name.trim().length > 100) return 'Enter a full name (2-100 characters)';
  if (!emailPattern.test(values.email || '')) return 'Enter a valid email address';
  if (!mobilePattern.test(values.mobile_no || '')) return 'Mobile number must be 10-15 digits';
  if (!values.password || values.password.length < 8 || !/[A-Za-z]/.test(values.password) || !/[0-9]/.test(values.password)) {
    return 'Password must be at least 8 characters with a letter and a number';
  }
  if (values.password !== values.confirm_password) return 'Passwords do not match';
  if (values.aadhar_number && !/^[0-9]{12}$/.test(values.aadhar_number)) return 'Aadhar number must be 12 digits';
  return '';
};

const registerFields = `
  <label>
    Full name
    <input name="full_name" autocomplete="name" maxlength="100" required />
  </label>
  <label>
    Email
    <input name="email" type="email" autocomplete="email" required />
  </label>
  <label>
    Mobile number
    <input name="mobile_no" inputmode="numeric" autocomplete="tel" required />
  </label>
  <label>
    Password
    <input name="password" type="password" autocomplete="new-password" minlength="8" required />
  </label>
  <label>
    Confirm password
    <input name="confirm_password" type="password" autocomplete="new-password" minlength="8" required />
  </label>
  <label>
    Aadhar number <span class="muted">(optional)</span>
    <input name="aadhar_number" inputmode="numeric" maxlength="12" />
  </label>
`;

const loginFields = `
  <label>
    Email
    <input name="email" type="email" autocomplete="email" required />
  </label>
  <label>
    Password
    <input name="password" type="password" autocomplete="current-password" required />
  </label>
`;

export function renderAuthPage(root, { mode, params, navigate }) {
  const isRegister = mode === 'register';
  const next = safeNextPath(params.next, '/');

  root.innerHTML = `
    <section class="card auth-card">
      <h1>${isRegister ? 'Create account' : 'Sign in'}</h1>
      <p class="muted">${isRegister ? 'Register to shop, save items and place orders.' : 'Sign in to continue shopping with Cartly.'}</p>
      <form class="auth-form" novalidate>
        ${isRegister ? registerFields : loginFields}
        <button type="submit" class="button">${isRegister ? 'Create account' : 'Sign in'}</button>
      </form>
      <div class="status-message info" role="status" aria-live="polite">${isRegister ? 'Complete the form to register.' : 'Enter your credentials to continue.'}</div>
      <p class="auth-switch">
        ${isRegister
          ? `Already registered? <a href="#/login?next=${encodeURIComponent(next)}">Sign in</a>`
          : `New to Cartly? <a href="#/register?next=${encodeURIComponent(next)}">Create an account</a>`}
      </p>
    </section>
  `;

  const form = root.querySelector('form');
  const status = root.querySelector('.status-message');
  const button = form.querySelector('button[type="submit"]');
  let busy = false;

  const setBusy = (value) => {
    busy = value;
    form.querySelectorAll('input, button').forEach((field) => {
      field.disabled = value;
    });
    button.textContent = value ? 'Please wait...' : (isRegister ? 'Create account' : 'Sign in');
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;

    const values = getFormValues(form);
    const validationError = isRegister ? validateRegister(values) : validateLogin(values);
    if (validationError) {
      setStatus(status, 'error', validationError);
      return;
    }

    setBusy(true);
    setStatus(status, 'info', isRegister ? 'Creating account...' : 'Signing in...');

    try {
      if (isRegister) {
        const payload = {
          full_name: values.full_name.trim(),
          email: values.email.trim(),
          mobile_no: values.mobile_no.trim(),
          password: values.password
        };
        if (values.aadhar_number) payload.aadhar_number = Number(values.aadhar_number);

        await registerUser(payload);
        setStatus(status, 'success', 'Account created. Signing you in...');
      }

      const result = await loginUser({ email: values.email.trim(), password: values.password });
      setSession(result.token, result.user);
      setStatus(status, 'success', isRegister ? 'Account created and signed in.' : 'Signed in successfully.');
      setTimeout(() => navigate(next), 250);
    } catch (error) {
      setStatus(status, 'error', error && error.message ? error.message : 'Unable to continue');
      setBusy(false);
    }
  });
}

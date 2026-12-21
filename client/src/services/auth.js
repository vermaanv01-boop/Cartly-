import { apiRequest } from './api.js';

export function registerUser(payload) {
  return apiRequest('/user/register', {
    method: 'POST',
    auth: false,
    body: JSON.stringify(payload)
  });
}

export function loginUser(payload) {
  return apiRequest('/user/login', {
    method: 'POST',
    auth: false,
    body: JSON.stringify(payload)
  });
}

export function logoutUser() {
  return apiRequest('/user/logout', { method: 'POST' });
}

export function getCurrentUser() {
  return apiRequest('/user/me');
}

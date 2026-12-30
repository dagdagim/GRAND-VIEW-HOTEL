import axios from 'axios';
import { apiAddress } from './address';

const API_BASE_URL = apiAddress(import.meta.env.VITE_API_URL, import.meta.env.PROD);

// Dedicated Axios client for In-Room Guest Portal
// Fully isolated from PMS staff auth tokens and PMS session storage
const guestClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Automatically inject guest portal token if present
guestClient.interceptors.request.use((config) => {
  const guestToken = localStorage.getItem('guest_portal_token');
  if (guestToken && config.headers) {
    config.headers.set('Authorization', `Bearer ${guestToken}`);
  }
  return config;
});

// When the stay has ended or the passcode is no longer valid, forget the session and tell the page
guestClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const isLogin = error.config?.url?.includes('/guest-portal/login');
    if (!isLogin && error.response?.status === 401) {
      localStorage.removeItem('guest_portal_token');
      const { error: message, checkedOut } = error.response.data || {};
      window.dispatchEvent(new CustomEvent('guest_session_ended', { detail: { message, checkedOut: !!checkedOut } }));
    }
    return Promise.reject(error);
  }
);

export default guestClient;

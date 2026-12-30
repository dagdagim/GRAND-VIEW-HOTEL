import axios from 'axios';

const rawApiUrl = import.meta.env.VITE_API_URL;
const API_BASE_URL = (rawApiUrl && !rawApiUrl.includes('your-hotel-backend'))
  ? rawApiUrl
  : (import.meta.env.PROD ? 'https://grand-view-hotel-backend.vercel.app/api' : '/api');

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

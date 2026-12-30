import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { fetchRooms } from './lib/rooms';
import './fonts.css';
import './index.css';

// These pages show the rooms: ask for them now, not after the page has been put together
if (['/', '/rooms'].includes(window.location.pathname)) fetchRooms().catch(() => {});

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

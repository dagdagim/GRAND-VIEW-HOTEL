import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { apiAddress } from './src/api/address';

/**
 * Lets the browser fetch the page's own script, and the room list, together with the main script instead of after it.
 * This saves a phone two waits before the first photo.
 */
const earlyStart = (): Plugin => {
  let api = '';
  const pages: [string, string][] = [
    ['^/$', 'HomePage'],
    ['^/rooms', 'RoomsPage'],
    ['^/booking/?$', 'BookingPage'],
    ['^/room[/-]', 'GuestRoomPortalPage']
  ];
  return {
    name: 'early-start',
    apply: 'build',
    configResolved: (config) => {
      api = apiAddress(loadEnv(config.mode, config.envDir || config.root).VITE_API_URL, true);
    },
    transformIndexHtml: {
      order: 'post',
      handler: (_html, { bundle }) => {
        const chunks = Object.values(bundle || {}).flatMap((file) => (file.type === 'chunk' ? [file] : []));
        const main = chunks.find((chunk) => chunk.isEntry);
        const files = pages.map(([path, name]) => {
          const page = chunks.find((chunk) => chunk.name === name);
          return [path, page ? [page.fileName, ...page.imports.filter((file) => file !== main?.fileName)] : []];
        });
        const script = `(function(p){${JSON.stringify(files)}.forEach(function(e){if(new RegExp(e[0]).test(p))e[1].forEach(function(f){var l=document.createElement('link');l.rel='modulepreload';l.href='/'+f;document.head.appendChild(l)})});if(/^\\/(rooms\\/?)?$/.test(p)&&window.fetch)window.earlyRooms=fetch(${JSON.stringify(`${api}/public/rooms`)}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})})(location.pathname)`;
        // Before the stylesheet, which would hold the script back
        return [{ tag: 'script', children: script, injectTo: 'head-prepend' }];
      }
    }
  };
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), earlyStart()],
  // three.js is one large file, but it is fetched only after the home page has loaded
  build: { chunkSizeWarningLimit: 700 },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true
      }
    }
  }
});

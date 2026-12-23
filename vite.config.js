import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  plugins: [react()],
  define: { __VERSION__: JSON.stringify(pkg.version), __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC') },
  server: {
    port: 5173,
    proxy: {
      '/jellyfin-proxy': {
        target: 'https://doemper.indigo.usbx.me/jellyfin',
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/jellyfin-proxy/, ''),
      },
    },
  },
});

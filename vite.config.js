import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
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

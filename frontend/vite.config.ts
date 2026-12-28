import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// Where the dev server proxies /api and /uploads (override for e2e runs)
const apiTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:8000';

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(process.env.VITE_APP_VERSION ?? 'dev'),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3000,
    // No changeOrigin: the API compares Host with the page's origin before it accepts a change
    proxy: {
      '/api': {
        target: apiTarget,
      },
      '/uploads': {
        target: apiTarget,
      },
    },
  },
});

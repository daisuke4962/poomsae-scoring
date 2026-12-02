import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Three pages: /judge/ (phones), /host/ (the host PC) and /display/ (the venue's monitor).
// In dev, WebSocket calls are proxied to the Node server on 8788.
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        root: resolve(__dirname, 'index.html'),
        judge: resolve(__dirname, 'judge/index.html'),
        host: resolve(__dirname, 'host/index.html'),
        display: resolve(__dirname, 'display/index.html'),
      },
    },
  },
  server: {
    port: 5174,
    proxy: {
      '/api': 'http://localhost:8788',
      '/ws': { target: 'ws://localhost:8788', ws: true },
    },
  },
});

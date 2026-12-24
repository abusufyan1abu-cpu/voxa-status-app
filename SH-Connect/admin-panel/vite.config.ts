import { defineConfig } from 'vite';

const backend = {
  target: process.env.ZEVQ_ADMIN_BACKEND_ORIGIN || 'https://voxa-status-app.onrender.com',
  changeOrigin: true,
  secure: true,
  proxyTimeout: 120000,
  timeout: 120000,
};

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5187,
    strictPort: true,
    proxy: {
      '/api/admin': backend,
      '/health': backend,
    },
  },
});

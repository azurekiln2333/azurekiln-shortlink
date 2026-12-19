import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      '/qr': 'http://127.0.0.1:3000',
      '/img': 'http://127.0.0.1:3000',
      '/api.php': 'http://127.0.0.1:3000',
      '/link.php': 'http://127.0.0.1:3000',
      '/health.php': 'http://127.0.0.1:3000',
      '/install/i.php': 'http://127.0.0.1:3000',
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
});

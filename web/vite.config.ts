import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    setupFiles: ['./src/test/setup.ts']
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8080'
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) {
            return undefined;
          }
          if (id.includes('@radix-ui') || id.includes('@floating-ui')) {
            return 'radix';
          }
          if (
            /node_modules\/(react|react-dom|scheduler|zustand|use-sync-external-store)\//.test(id)
          ) {
            return 'react';
          }
          if (id.includes('zod')) {
            return 'zod';
          }
          return 'vendor';
        }
      }
    }
  }
});

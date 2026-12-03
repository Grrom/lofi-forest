import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { lofiContentDev } from './vite-plugins/lofiContentDev';

export default defineConfig({
  plugins: [react(), lofiContentDev()],
  server: {
    host: true,
  },
  preview: {
    host: true,
  },
  resolve: {
    alias: {
      '@lofi/shared': resolve(__dirname, '../../packages/shared/src/index.ts'),
    },
  },
  build: {
    assetsDir: 'static',
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
});

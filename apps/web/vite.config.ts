import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { visualizer } from 'rollup-plugin-visualizer';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { vendorChunk, chunkFileName } from './vite.chunks.js';
import { pwaOptions } from './vite.pwa.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export default defineConfig({
  root: __dirname,
  server: {
    host: '127.0.0.1',
    allowedHosts: ['.ts.net'],
    proxy: {
      '/@api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: false,
      },
    },
  },
  build: {
    assetsDir: '@assets',
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks: vendorChunk,
        chunkFileNames: chunkFileName,
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA(pwaOptions),
    ...(process.env.ANALYZE === '1'
      ? [
          visualizer({
            filename: 'dist/stats.html',
            gzipSize: true,
            template: 'treemap',
          }),
        ]
      : []),
  ],
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    // Shared jsdom gaps (fake IntersectionObserver, Range.getClientRects).
    setupFiles: ['./src/test-setup.ts'],
    // Each file builds a fresh jsdom document and the Crepe suites
    // cold-start a full Milkdown/CodeMirror editor inside their first
    // test (~0.7-1.0s idle, more under a 376-file parallel run).
    testTimeout: 20_000,
    hookTimeout: 20_000,
    // Reuse one jsdom environment per worker instead of one per file;
    // it was ~55% of tracked time across 376 files.
    pool: 'vmThreads',
    projects: [
      {
        test: {
          // These load vite.config.ts (-> @tailwindcss/node ->
          // module.registerHooks), which the vm pools cannot provide.
          name: 'web-config',
          environment: 'node',
          pool: 'forks',
          include: ['vite.config.test.ts', 'vite.pwa.test.ts', 'src/browser-externals.guard.test.ts'],
        },
      },
      {
        test: {
          name: 'web-app',
          include: ['**/*.{test,spec}.?(c|m)[jt]s?(x)'],
          exclude: [
            '**/node_modules/**',
            '**/.git/**',
            'vite.config.test.ts',
            'vite.pwa.test.ts',
            'src/browser-externals.guard.test.ts',
          ],
        },
      },
    ],
  },
});

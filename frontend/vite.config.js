/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server runs on port 3000 to match the backend's default CORS origin
// (http://localhost:3000). Cookies + CSRF work because the session cookie is
// SameSite=Lax and the API is credentialed via withCredentials.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 3000,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 3000,
    strictPort: true,
  },
  build: {
    outDir: 'build',
    sourcemap: false,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.js',
    // Unit/component tests live beside source; the browser-driven specs in e2e/
    // are Playwright's, not Vitest's, so keep them out of this runner.
    include: ['src/**/*.test.{js,jsx}'],
    exclude: ['e2e/**', 'node_modules/**'],
  },
});


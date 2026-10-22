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
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@shared': path.resolve(__dirname, '../../packages/shared/src'),
      '@ui': path.resolve(__dirname, '../../packages/ui/src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      // proxy API requests to backend during dev
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
      },
      '/admin': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
        // Only forward API calls. Browser page loads for the /admin routes must get the web app.
        bypass(req) {
          if (req.method === 'GET' && req.headers.accept?.includes('text/html')) return '/index.html';
        },
      },
      '/books': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
      },
      '/auth': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
      },
      '/payments': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
      },
      '/me': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
        // Only forward API calls. Browser page loads for the /membership route must get the web app.
        bypass(req) {
          if (req.method === 'GET' && req.headers.accept?.includes('text/html')) return '/index.html';
        },
      },
      '/ai': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
      },
      '/audiobooks': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
      },
      '/narration': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
      },
      '/chat': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
      },
      '/search': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
        // Only forward API calls. Browser page loads for the /search route must get the web app.
        bypass(req) {
          if (req.method === 'GET' && req.headers.accept?.includes('text/html')) return '/index.html';
        },
      },
      '/dictionary': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
        // Browser page loads for the /dictionary route must get the web app.
        bypass(req) {
          if (req.method === 'GET' && req.headers.accept?.includes('text/html')) return '/index.html';
        },
      },
      '/space': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
        // Only forward API calls. Browser page loads for the /space route must get the web app.
        bypass(req) {
          if (req.method === 'GET' && req.headers.accept?.includes('text/html')) return '/index.html';
        },
      },
      '/whiteboards': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
        // Only forward API calls. Browser page loads for the /whiteboards route must get the web app.
        bypass(req) {
          if (req.method === 'GET' && req.headers.accept?.includes('text/html')) return '/index.html';
        },
      },
      '/podcasts': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
        // Only forward API calls. Browser page loads for the /podcasts route must get the web app.
        bypass(req) {
          if (req.method === 'GET' && req.headers.accept?.includes('text/html')) return '/index.html';
        },
      },
      '/stories': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
      },
      '/ws': {
        target: 'ws://localhost:3000',
        ws: true,
      },
    },
  },
});

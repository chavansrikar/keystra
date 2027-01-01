import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base keeps the same build working on Vercel and GitHub Pages project sites.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
});

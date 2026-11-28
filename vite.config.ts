import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  /*
   * GitHub Pages project site base path. Runtime asset URLs are built from
   * import.meta.env.BASE_URL so PLY, OBJ/MTL, textures and audio resolve under
   * this subpath.
   */
  base: '/when-things-remember/',
  server: {
    port: 5178,
    host: '127.0.0.1',
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 2000,
  },
});

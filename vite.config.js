import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  base: './',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/mermaid')) return 'mermaid';
          if (id.includes('node_modules/shiki')) return 'shiki';
          if (id.includes('node_modules/katex')) return 'katex';
          if (id.includes('node_modules/markdown-it')) return 'markdown';
          if (id.includes('node_modules/leaflet')) return 'leaflet';
          if (id.includes('node_modules/asciidoctor')) return 'asciidoctor';
          if (id.includes('node_modules/vega')) return 'vega';
        },
      },
    },
  },
  server: {
    port: 3000,
    open: false,
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.js'],
    coverage: {
      provider: 'v8',
      include: ['src/js/**/*.js'],
      exclude: ['src/js/renderers/*.js'],
    },
  },
});

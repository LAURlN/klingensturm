import { defineConfig } from 'vite';

export default defineConfig({
  // relative Pfade, damit das Spiel auch unter https://<name>.github.io/<repo>/ läuft
  base: './',
  build: {
    // three.js bringt das Bundle auf ~800 kB – Warnung dafür hochsetzen
    chunkSizeWarningLimit: 1200,
  },
});

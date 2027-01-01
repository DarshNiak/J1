import { defineConfig } from 'vitest/config';
export default defineConfig({
  base: './', // relative, so it works under /<repo>/ on GitHub Pages
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60000 },
});

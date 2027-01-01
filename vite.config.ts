import { defineConfig } from 'vitest/config';
/** Names every on-demand chunk in the page, so the service worker stores the whole game for offline play. */
const nameChunks = { name: 'name-chunks', transformIndexHtml: { order: 'post' as const, handler(html: string, ctx: { bundle?: Record<string, unknown> }) {
  return Object.keys(ctx.bundle ?? {}).filter((f) => f.startsWith('assets/') && !html.includes(f)).map((f) => ({ tag: 'link', attrs: { rel: 'prefetch', href: `./${f}` }, injectTo: 'head' as const }));
} } };
export default defineConfig({
  plugins: [nameChunks],
  base: './', // relative, so it works under /<repo>/ on GitHub Pages
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60000 },
});

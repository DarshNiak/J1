import { defineConfig } from 'vitest/config';
/** Run by hand: npx vitest run --config tests/pending/vitest.config.ts
 *  `npm test` only picks up *.test.ts, so *.pending.ts files never reach the deploy workflow. */
export default defineConfig({ test: { include: ['tests/pending/**/*.pending.ts'], testTimeout: 300000, silent: false } });

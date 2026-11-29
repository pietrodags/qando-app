import { defineConfig } from 'vitest/config';

// The workspace packages are tested from their TypeScript sources, without building them first.
export default defineConfig({
  ssr: { resolve: { conditions: ['@qando/source'] } },
  test: { include: ['src/**/*.test.ts'] },
});

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = (name: string) => fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@awt/schema': src('schema'),
      '@awt/core': src('core'),
      '@awt/mcp': src('mcp'),
      '@awt/cli': fileURLToPath(new URL('./packages/cli/src/cli.ts', import.meta.url)),
    },
  },
  test: {
    include: ['packages/{schema,core,mcp,cli,viewer}/test/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});

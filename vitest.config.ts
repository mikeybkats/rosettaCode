import { fileURLToPath } from 'node:url';
import { playwright } from '@vitest/browser-playwright';
import { defaultExclude, defineConfig } from 'vitest/config';

const src = (name: string) => fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));
const vrtPattern = '**/*.vrt.test.ts';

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
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['packages/{schema,core,mcp,cli,viewer}/test/**/*.test.ts'],
          exclude: [vrtPattern, ...defaultExclude],
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
      {
        extends: true,
        // Screenshot baselines include the platform in the filename. Overflow checks run everywhere;
        // pixel comparisons run on macOS, matching the Playwright viewer suite.
        define: {
          'import.meta.env.VRT_SCREENSHOTS': JSON.stringify(process.platform === 'darwin' ? '1' : '0'),
        },
        test: {
          name: 'vrt',
          include: ['packages/viewer/test/**/*.vrt.test.ts'],
          globalSetup: ['./packages/viewer/test/vrt-global-setup.ts'],
          testTimeout: 60_000,
          hookTimeout: 60_000,
          fileParallelism: false,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium', viewport: { width: 1280, height: 800 } }],
            expect: {
              toMatchScreenshot: {
                comparatorOptions: { allowedMismatchedPixelRatio: 0.02 },
              },
            },
          },
        },
      },
    ],
  },
});

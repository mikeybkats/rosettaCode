import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  // Screenshot baselines are checked in for macOS only (fonts render differently elsewhere). On
  // other platforms the behaviour tests still run; add baselines with `pnpm test:e2e:update`.
  ignoreSnapshots: process.platform !== 'darwin',
  reporter: [['list']],
  // Screenshots are compared per platform; font rendering differs between macOS and Linux.
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}-{platform}/{arg}{ext}',
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.02, animations: 'disabled' } },
  use: { viewport: { width: 1440, height: 900 }, browserName: 'chromium' },
  projects: [
    { name: 'light', use: { colorScheme: 'light' } },
    { name: 'dark', use: { colorScheme: 'dark' } },
  ],
});

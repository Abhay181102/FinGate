import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 120000,
  workers: 1,
  retries: 0,
  reporter: [
    ['list'],
    ['html', { open: 'always', outputFolder: 'test-results/html-report' }],
  ],
  use: {
    baseURL: 'http://localhost:5173',
    headless: false,
    viewport: { width: 1400, height: 900 },
    screenshot: 'on',
    video: 'on',
    trace: 'on',
    actionTimeout: 15000,
  },
  outputDir: 'test-results/artifacts',
});

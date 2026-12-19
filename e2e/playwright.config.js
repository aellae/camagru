import { defineConfig, devices } from '@playwright/test';

const PORT = process.env.E2E_PORT || '3100';

export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.js',
  workers: 1, // one shared app and one shared account
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    storageState: '.auth/member.json',
    trace: 'retain-on-failure',
    permissions: ['camera'],
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `node --disable-warning=ExperimentalWarning server.mjs`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false,
    env: { E2E_PORT: PORT },
    timeout: 20_000,
  },
});

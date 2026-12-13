import { defineConfig } from '@playwright/test'
import { readFileSync } from 'node:fs'
const baseURL = 'https://localhost:8794'
export default defineConfig({
  testDir: '.',
  testMatch: 'kitchen.spec.ts',
  workers: 1,
  timeout: 60000,
  reporter: 'list',
  use: { baseURL, ignoreHTTPSErrors: true, actionTimeout: 6500 },
  webServer: {
    cwd: process.cwd(),
    command: 'node integration/proxy.mjs',
    env: {
      LOCAL_DEV: '0',
      APP_ORIGIN: baseURL,
      TRUST_PROXY: '1',
      PORT: '8793',
      ADMIN_PASSWORD: readFileSync('.dev.vars', 'utf8')
        .match(/^ADMIN_PASSWORD=(.+)$/m)![1]
        .trim(),
    },
    ignoreHTTPSErrors: true,
    url: baseURL + '/healthz',
    reuseExistingServer: false,
  },
})

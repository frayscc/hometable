import { defineConfig } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
const baseURL = 'http://localhost:8791'
const dir = '.wrangler/test-' + randomUUID()
const temp = resolve(dir)
process.once('exit', () => rmSync(temp, { recursive: true, force: true }))
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 60000,
  reporter: 'list',
  use: { baseURL, actionTimeout: 6500 },
  webServer: {
    cwd: process.cwd(),
    command: `wrangler d1 migrations apply hometable --config wrangler.local.jsonc --local --persist-to ${dir} && wrangler dev --config wrangler.local.jsonc --local --ip 127.0.0.1 --port 8791 --persist-to ${dir} --show-interactive-dev-session=false --log-level error`,
    url: baseURL,
    reuseExistingServer: false,
  },
})

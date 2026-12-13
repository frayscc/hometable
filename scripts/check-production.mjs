import { spawn } from 'node:child_process'
import { chromium } from '@playwright/test'
const server = spawn(
  'node',
  ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4173'],
  { stdio: 'ignore' },
)
let browser
try {
  for (let i = 0; i < 40; i++) {
    try {
      if ((await fetch('http://127.0.0.1:4173')).ok) break
    } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  browser = await chromium.launch()
  const p = await browser.newPage()
  await p.goto('http://127.0.0.1:4173')
  if (await p.locator('.dev-dock').count())
    throw new Error('Development dock visible in production')
  await p.goto('http://127.0.0.1:4173/settings')
  if (await p.getByRole('button', { name: '恢复演示数据' }).count())
    throw new Error('Reset visible in production')
  console.log('Production preview: development dock and reset control are absent.')
} finally {
  await browser?.close()
  server.kill()
}

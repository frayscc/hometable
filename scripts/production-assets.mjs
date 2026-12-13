import { cpSync, mkdirSync, writeFileSync, readFileSync, renameSync, existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
// Publish from an allowlist. Never copy the prototype's demo photos, local
// commercial fonts, or the application data directory into Workers Assets.
const path = '.local/site-' + randomUUID()
mkdirSync(path, { recursive: true })
for (const file of [
  'assets',
  'favicon.svg',
  'paper-grain.svg',
  'ink-bamboo.svg',
  'fonts/ma-shan-zheng.woff2',
  'fonts/OFL-MaShanZheng.txt',
]) {
  cpSync('dist/' + file, path + '/' + file, { recursive: true })
}
const index = readFileSync('dist/index.html', 'utf8')
writeFileSync(
  path + '/index.html',
  index.replace('/fonts/jiangang/font.css', '/fonts/production.css'),
)
writeFileSync(
  path + '/fonts/production.css',
  `@font-face{font-family:"HomeTable Jiangang";font-style:normal;font-weight:400;font-display:swap;src:local("FZZJ-JGKSJF"),local("方正字迹-坚刚楷书 简繁"),url("./ma-shan-zheng.woff2") format("woff2")}`,
)
writeFileSync(
  path + '/_headers',
  `/*
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Permissions-Policy: publickey-credentials-get=(self), publickey-credentials-create=(self)
  Content-Security-Policy: default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob:; form-action 'self'
`,
)
if (existsSync('.local/site')) renameSync('.local/site', '.local/previous-site-' + randomUUID())
renameSync(path, '.local/site')

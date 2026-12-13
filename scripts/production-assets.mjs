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
  'fonts/OFL-MaShanZheng.txt',
]) {
  cpSync((file === 'assets' ? 'dist/' : 'public/') + file, path + '/' + file, { recursive: true })
}
const custom = process.env.HOMETABLE_WEBFONT
if (custom && custom !== 'licensed') throw new Error('Unknown HOMETABLE_WEBFONT')
const source = custom ? '.local/licensed-font' : 'public/fonts/open'
const manifest = JSON.parse(readFileSync(source + '/manifest.json', 'utf8'))
for (const { file } of manifest.shards) {
  if (!/^(common|part-\d+)-[a-f0-9]{10}\.woff2$/.test(file)) throw new Error('Invalid font shard')
  cpSync(source + '/' + file, path + '/fonts/' + file)
}
cpSync(source + '/font.css', path + '/fonts/title.css')
const index = readFileSync('dist/index.html', 'utf8')
writeFileSync(path + '/index.html', index.replace('/fonts/open/font.css', '/fonts/title.css'))
writeFileSync(
  path + '/_headers',
  `/assets/*
  Cache-Control: public, max-age=31536000, immutable
/fonts/common-*
  Cache-Control: public, max-age=31536000, immutable
/fonts/part-*
  Cache-Control: public, max-age=31536000, immutable
/fonts/title.css
  Cache-Control: no-cache
/*
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Permissions-Policy: publickey-credentials-get=(self), publickey-credentials-create=(self)
  Content-Security-Policy: default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob:; form-action 'self'
`,
)
if (existsSync('.local/site')) renameSync('.local/site', '.local/previous-site-' + randomUUID())
renameSync(path, '.local/site')
// Local Worker assets use the same curated output, plus demo images only on explicit request.
for (const file of ['index.html', 'fonts', 'favicon.svg', 'paper-grain.svg', 'ink-bamboo.svg'])
  cpSync('.local/site/' + file, 'dist/' + file, { recursive: true })

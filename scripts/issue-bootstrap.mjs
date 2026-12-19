import { randomBytes, createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const dir = '.local'
mkdirSync(dir, { recursive: true, mode: 0o700 })
const password = randomBytes(24).toString('base64url')
const file = dir + '/bootstrap-' + Date.now() + '.txt'
const digest = createHash('sha256').update(password).digest('hex')
const sql = `INSERT INTO bootstrap(id,digest,expires) SELECT 1,'${digest}',unixepoch()+86400 WHERE NOT EXISTS(SELECT 1 FROM passkeys) AND NOT EXISTS(SELECT 1 FROM owner_auth) ON CONFLICT(id) DO UPDATE SET digest=excluded.digest,expires=excluded.expires WHERE expires<=unixepoch() RETURNING expires`
if (process.argv.includes('--console')) {
  writeFileSync(file, password + '\n', { flag: 'wx', mode: 0o600 })
  console.log('仅在自己的 D1 控制台执行以下语句。返回 expires 时使用 ' + file)
  console.log(sql)
  process.exit(0)
}
if (!process.argv.includes('--maintainer')) throw new Error('请用 --console 生成初始化语句')
const rows = JSON.parse(
  execFileSync(
    './node_modules/.bin/wrangler',
    [
      'd1',
      'execute',
      'hometable',
      '--remote',
      '--config',
      'wrangler.production.jsonc',
      '--json',
      '--command',
      sql,
    ],
    { encoding: 'utf8' },
  ),
)
if (!rows[0]?.results?.length) throw new Error('厨房已认领或已有有效的初始化密码，无需重新生成。')
writeFileSync(file, password + '\n', { flag: 'wx', mode: 0o600 })
console.log(file, new Date(rows[0].results[0].expires * 1000).toISOString())

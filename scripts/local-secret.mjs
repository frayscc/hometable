import { existsSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
if (!existsSync('.dev.vars')) {
  writeFileSync('.dev.vars', 'ADMIN_PASSWORD=' + randomBytes(24).toString('base64url') + '\n', {
    flag: 'wx',
    mode: 0o600,
  })
  console.log('已生成本机厨房密码，见项目根目录 .dev.vars')
}

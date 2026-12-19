// Run the Docker Hub template without touching the operator's npm network, .env or data.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'hometable-compose-'))
const project = 'hometable-' + randomUUID()
const image = process.argv[2] || 'hometable:verify'
const env = {
  ...process.env,
  APP_ORIGIN: 'https://kitchen.example.com',
  ADMIN_PASSWORD: randomUUID(),
  BACKUP_INTERVAL_HOURS: '0',
  BACKUP_KEEP: '1',
}
const docker = (...args) => execFileSync('docker', args, { cwd: dir, env, encoding: 'utf8' }).trim()
const compose = (...args) =>
  docker('compose', '-p', project, '-f', 'compose.hub.yml', '-f', 'test.json', ...args)
const up = () =>
  compose(
    'up',
    '-d',
    '--force-recreate',
    '--wait',
    '--wait-timeout',
    '60',
    '--pull',
    'never',
    '--no-build',
  )
const backup = (cmd) =>
  JSON.parse(compose('exec', '-T', 'hometable', 'node', 'scripts/backup.mjs', cmd))
let network = false
try {
  copyFileSync('compose.hub.yml', join(dir, 'compose.hub.yml'))
  writeFileSync(
    join(dir, 'test.json'),
    JSON.stringify({
      services: { hometable: { image } },
      networks: { npm: { name: project } },
    }),
  )
  const data = join(dir, 'data')
  mkdirSync(data)
  // The enclosing random directory stays mode 0700, CI's UID may not be UID 1000.
  chmodSync(data, 0o777)
  docker('network', 'create', project)
  network = true
  up()
  assert.ok(existsSync(join(data, 'hometable.db')))
  assert.ok(existsSync(join(data, 'photos')))
  const container = compose('ps', '-q', 'hometable')
  assert.equal(docker('port', container), '')
  const proxy = (setup) =>
    JSON.parse(
      docker(
        'run',
        '--rm',
        '--pull',
        'never',
        '--network',
        project,
        '-e',
        'ADMIN_PASSWORD',
        image,
        'node',
        '-e',
        `
      const req=require('node:http').request({
        host:'hometable',port:8787,path:'/api/auth/${setup ? 'setup' : 'status'}',method:'${setup ? 'POST' : 'GET'}',
        headers:{Host:'kitchen.example.com',Origin:'https://kitchen.example.com',
          'X-Forwarded-Proto':'https','X-Forwarded-For':'192.0.2.5'}
      },res=>{if(res.statusCode!==200) process.exitCode=1;res.pipe(process.stdout)})
      req.end(${setup ? "JSON.stringify({initialPassword:process.env.ADMIN_PASSWORD,newPassword:'test-compose-password'})" : 'undefined'})
    `,
      ),
    )
  assert.equal(proxy(true).ok, true)
  const saved = backup('create')
  env.ADMIN_PASSWORD = ''
  up()
  assert.equal(proxy(false).initialized, true)
  assert.equal(backup('verify').verified, saved.snapshot)
  console.log('Compose passed: external network, no published ports, bind mount and recreate')
} finally {
  try {
    if (network) {
      compose('down')
      docker('network', 'rm', project)
      // Clean up the isolated mount as its owner. The Linux runner can have a different UID.
      if (existsSync(join(dir, 'data', 'photos'))) {
        docker(
          'run',
          '--rm',
          '--network',
          'none',
          '--pull',
          'never',
          '-v',
          join(dir, 'data') + ':/data',
          image,
          'node',
          '-e',
          "for (const sub of ['backups','photos']) require('fs').rmSync('/data/'+sub,{recursive:true,force:true})",
        )
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

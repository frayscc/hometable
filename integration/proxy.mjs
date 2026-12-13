import { createServer } from 'node:https'
import { request } from 'node:http'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { once } from 'node:events'
const dir = mkdtempSync('.local/node-')
process.env.DATA_DIR = dir
const key = dir + '/key.pem',
  cert = dir + '/cert.pem'
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    key,
    '-out',
    cert,
    '-subj',
    '/CN=localhost',
    '-days',
    '1',
  ],
  { stdio: 'ignore' },
)
await import('../.local/server.mjs')
const proxy = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  const upstream = request(
    {
      hostname: '127.0.0.1',
      port: 8793,
      path: req.url,
      method: req.method,
      headers: {
        ...req.headers,
        'x-forwarded-host': req.headers.host,
        'x-forwarded-proto': 'https',
        'x-forwarded-for': req.socket.remoteAddress,
      },
    },
    (reply) => {
      res.writeHead(reply.statusCode, reply.headers)
      reply.pipe(res)
    },
  )
  upstream.on('error', () => res.destroy())
  req.pipe(upstream)
})
proxy.listen(8794, '127.0.0.1')
await once(proxy, 'listening')
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => proxy.close())
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))

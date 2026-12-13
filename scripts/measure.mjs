// Serve an isolated, synthetic public menu. Never connect to production or log cookies.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { resolve, extname } from 'node:path'
import { gzipSync } from 'node:zlib'
import { chromium, webkit, devices } from 'playwright'
const root = resolve(process.argv[2] || '.local/site')
const browser = await chromium.launch()
const prep = await browser.newPage()
const assets = new Map()
const dishes = []
for (let i = 0; i < 6; i++) {
  const raw = readFileSync('public/demo/' + (52945 + i) + '.jpg').toString('base64')
  const pair = await prep.evaluate(async (raw) => {
    const image = new Image()
    image.src = 'data:image/jpeg;base64,' + raw
    await image.decode()
    const c = document.createElement('canvas')
    const render = (img, w, type, q) => {
      c.width = w
      c.height = w * 0.75
      c.getContext('2d').drawImage(img, 0, 0, w, c.height)
      return c.toDataURL(type, q).split(',')[1]
    }
    const hd = render(image, 1600, 'image/jpeg', 0.84)
    image.src = 'data:image/jpeg;base64,' + hd
    await image.decode()
    return [hd, render(image, 320, 'image/webp', 0.8), render(image, 800, 'image/webp', 0.8)]
  }, raw)
  const [cover, thumb, standard] = pair.map((data, j) => {
    const url = '/api/media/' + String(i * 3 + j).padStart(64, '0') + (j ? '.webp' : '.jpeg')
    assets.set(url, Buffer.from(data, 'base64'))
    return url
  })
  dishes.push({
    id: String(i),
    name: ['番茄炒蛋', '红烧肉', '清蒸鱼', '白切鸡', '家常豆腐', '小炒肉'][i],
    intro: '家常菜',
    category: '家常',
    cover,
    versions: { thumb, standard, width: 1600, plate: false },
  })
}
await prep.close()
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  let body = assets.get(path)
  let type =
    {
      '.css': 'text/css',
      '.js': 'text/javascript',
      '.woff2': 'font/woff2',
      '.jpeg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.webp': 'image/webp',
    }[extname(path)] || 'text/html'
  if (process.env.SIM_ID) console.log(path.startsWith('/api/media/') ? 'media' : path)
  if (path === '/api/owner/kitchen') {
    res.statusCode = 401
    body = '{}'
  }
  if (path === '/api/menu' || path === '/api/home') body = JSON.stringify({ host: '小林', dishes })
  if (path.startsWith('/api/') && !assets.has(path)) type = 'application/json'
  const file = resolve(root, '.' + (path === '/' ? '/index.html' : path))
  if (!file.startsWith(root + '/')) return res.writeHead(404).end()
  try {
    body ??= readFileSync(file)
  } catch {
    return res.writeHead(404).end()
  }
  if (path === '/fonts/production.css') body = String(body).replace(/local\([^)]+\),/g, '')
  if (/text|json|javascript|svg/.test(type)) {
    body = gzipSync(body)
    res.setHeader('content-encoding', 'gzip')
  }
  res.setHeader('content-type', type)
  res.end(body)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
console.log(
  'fixture bytes',
  Array.from(assets.values(), (b) => b.length),
)
async function run(b, device, weak) {
  const page = await b.newPage(devices[device])
  if (weak) {
    const c = await page.context().newCDPSession(page)
    await c.send('Network.enable')
    await c.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: 200000,
      uploadThroughput: 100000,
    })
  }
  await page.addInitScript(() => {
    if (PerformanceObserver.supportedEntryTypes.includes('largest-contentful-paint'))
      new PerformanceObserver((l) => (window.lcp = l.getEntries().at(-1).startTime)).observe({
        type: 'largest-contentful-paint',
        buffered: true,
      })
  })
  await page.goto('http://127.0.0.1:' + server.address().port + '/', {
    waitUntil: 'domcontentloaded',
  })
  await page.waitForSelector('.menu-dish img', { timeout: 45000 })
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.allSettled([...document.images].map((i) => i.decode()))
  })
  await page.waitForTimeout(500)
  console.log(
    device,
    weak,
    await page.evaluate(() => {
      const list = performance.getEntriesByType('resource')
      const bytes = (re) =>
        list.filter((r) => re.test(r.name)).reduce((t, r) => t + r.encodedBodySize, 0)
      return {
        imagesDone: Math.max(
          ...list.filter((r) => r.name.includes('/media/')).map((r) => r.responseEnd),
        ),
        ttfb: performance.getEntriesByType('navigation')[0]?.responseStart,
        fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
        lcp: window.lcp,
        js: bytes(/\.js$/),
        css: bytes(/\.css$/),
        font: bytes(/woff2$/),
        photos: bytes(/media/),
        failed: [...document.images].filter((i) => !i.naturalWidth).length,
        loaded: document.images.length,
        overflow: document.body.scrollWidth > innerWidth,
      }
    }),
  )
  if (process.env.CAPTURE) await page.screenshot({ path: '.local/' + device + '.png' })
  await page.close()
}
for (let i = 0; i < Number(process.env.RUNS || 1); i++) await run(browser, 'Pixel 7', true)
if (process.env.CAPTURE) {
  await run(browser, 'Desktop Chrome', false)
  const safari = await webkit.launch()
  await run(safari, 'iPhone 15', false)
  await safari.close()
}
if (process.env.SIM_ID) {
  const { execFileSync } = await import('node:child_process')
  const run = (...args) => execFileSync('xcrun', ['simctl', ...args])
  run('openurl', process.env.SIM_ID, 'http://127.0.0.1:' + server.address().port + '/')
  await new Promise((r) => setTimeout(r, 9000))
  run('io', process.env.SIM_ID, 'screenshot', '.local/safari.png')
}
await browser.close()
server.close()

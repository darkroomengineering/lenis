// Static server for the Lenis iOS touch device test. Usage: node serve.mjs [port=5700]
// Serves this folder on every interface (the iPhone reaches it on the PC's LAN IP) and
// appends each report the page POSTs to results.jsonl.
import { appendFileSync, createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.argv[2] ?? 5700)
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
}

createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (req.method === 'POST' && url.pathname === '/report') {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
    })
    req.on('end', () => {
      appendFileSync(join(ROOT, 'results.jsonl'), `${body.replace(/\n/g, ' ')}\n`)
      res.writeHead(204).end()
    })
    return
  }
  const path = normalize(join(ROOT, url.pathname === '/' ? 'index.html' : url.pathname))
  if (!path.startsWith(ROOT) || !existsSync(path) || !statSync(path).isFile()) {
    res.writeHead(404).end('not found')
    return
  }
  res.writeHead(200, {
    'content-type': TYPES[extname(path)] ?? 'application/octet-stream',
    'cache-control': 'no-store',
  })
  createReadStream(path).pipe(res)
}).listen(PORT, '0.0.0.0', () => console.log(`serving ${ROOT} on http://0.0.0.0:${PORT}`))

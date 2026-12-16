import { existsSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const DIST_DIR = resolve(import.meta.dir, 'dist')
const SHOWCASE_API =
  process.env.SHOWCASE_API_URL || 'https://lenis-api.drkrm.workers.dev'
const PORT = Number(process.env.PORT || 4173)

function resolveStaticFile(
  pathname: string,
  wantsMarkdown: boolean
): string | null {
  const clean = pathname.replace(/\/+$/, '') || '/'
  if (wantsMarkdown) {
    const mdPath =
      clean === '/'
        ? join(DIST_DIR, 'index.md')
        : join(DIST_DIR, `${clean.slice(1)}.md`)
    if (existsSync(mdPath)) return mdPath
  }
  if (clean === '/') {
    const idx = join(DIST_DIR, 'index.html')
    return existsSync(idx) ? idx : null
  }
  const exact = join(DIST_DIR, clean.slice(1))
  if (existsSync(exact) && statSync(exact).isFile()) return exact
  const nested = join(DIST_DIR, clean.slice(1), 'index.html')
  if (existsSync(nested)) return nested
  return null
}

async function handleApi(req: Request, pathname: string): Promise<Response> {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 })
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const upstreamMap: Record<string, string> = {
    '/api/newsletter': '/newsletter/subscribe',
    '/api/newsletter/country': '/newsletter/country',
    '/api/newsletter/unsubscribe': '/newsletter/unsubscribe',
    '/api/submit': '/submit',
  }
  const target = upstreamMap[pathname]
  if (target) {
    const upstream = await fetch(`${SHOWCASE_API}${target}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (pathname === '/api/newsletter/country')
      return new Response(null, { status: 204 })
    const text = await upstream.text()
    return new Response(text || '{"success":true}', {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  if (pathname === '/api/sponsor') {
    return Response.json({ success: true })
  }
  return Response.json({ error: 'Not found' }, { status: 404 })
}

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url)
    if (url.pathname === '/home') {
      return Response.redirect(new URL('/', url.origin), 308)
    }
    if (url.pathname === '/_vercel/image') {
      const target = url.searchParams.get('url')
      if (target && /^https?:\/\//.test(target)) {
        return Response.redirect(target, 302)
      }
      return new Response('Bad image URL', { status: 400 })
    }
    if (url.pathname.startsWith('/api/')) {
      return handleApi(req, url.pathname)
    }

    const wantsMd =
      (req.headers.get('accept') ?? '').includes('text/markdown') ||
      url.searchParams.get('mode') === 'agent'

    const filePath = resolveStaticFile(url.pathname, wantsMd)
    if (!filePath) {
      const notFoundPath = join(DIST_DIR, wantsMd ? '404.md' : '404.html')
      return new Response(Bun.file(notFoundPath), {
        status: 404,
        headers: {
          'Content-Type': wantsMd
            ? 'text/markdown; charset=utf-8'
            : 'text/html; charset=utf-8',
          'X-Robots-Tag': 'noindex, nofollow',
          Vary: 'Accept',
        },
      })
    }

    const isImmutable =
      url.pathname.startsWith('/assets/') ||
      url.pathname.startsWith('/fonts/') ||
      url.pathname.startsWith('/models/')

    const headers = new Headers({
      'Cache-Control': isImmutable
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=0, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    })
    if (filePath.endsWith('.md')) {
      headers.set('Content-Type', 'text/markdown; charset=utf-8')
      headers.set('Vary', 'Accept')
    } else if (filePath.endsWith('.html')) {
      headers.set('Vary', 'Accept')
    }
    return new Response(Bun.file(filePath), { headers })
  },
})

console.log(
  `Lenis Nulla preview server running at http://localhost:${server.port}`
)

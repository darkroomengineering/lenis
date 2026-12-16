import { createHash } from 'node:crypto'
import {
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { SITE_URL } from './src/lib/html'
import {
  type MajorSponsor,
  pickHomeShowcase,
  type ShowcaseEntry,
  type SubmitOptions,
} from './src/lib/showcase'
import {
  renderPlaygroundPages,
  renderSlideshowExamplePage,
  renderSnapExamplePage,
  renderSyncExamplePage,
} from './src/pages/examples-playground'
import { renderHomePage } from './src/pages/home'
import {
  renderNotFoundPage,
  renderPrivacyPage,
  renderSponsorPage,
  renderSubscribePage,
  renderTemplatesPage,
  renderUnsubscribePage,
} from './src/pages/pages'
import {
  renderShowcaseEntryPage,
  renderShowcasePage,
  renderSubmitPage,
} from './src/pages/showcase'

const SITE_DIR = resolve(import.meta.dir)
const DIST_DIR = join(SITE_DIR, 'dist')
const ASSETS_DIR = join(DIST_DIR, 'assets')
const SHOWCASE_API =
  process.env.SHOWCASE_API_URL || 'https://lenis-api.drkrm.workers.dev'

function shortHash(buf: Uint8Array | string): string {
  return createHash('sha256').update(buf).digest('hex').slice(0, 10)
}

function writeRoute(relPath: string, content: string): void {
  const full = join(DIST_DIR, relPath)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content, 'utf8')
}

async function fetchJson<T>(url: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) })
    if (!res.ok) return fallback
    return (await res.json()) as T
  } catch {
    return fallback
  }
}

function buildIconSprite(): string {
  const iconsDir = join(SITE_DIR, 'icons')
  const files = readdirSync(iconsDir)
    .filter((f) => f.endsWith('.svg'))
    .sort()
  const symbols: string[] = []
  const PRESERVED_ATTRS = [
    'fill',
    'stroke',
    'stroke-width',
    'stroke-linecap',
    'stroke-linejoin',
  ]
  for (const file of files) {
    const id = `icon-${file.replace(/\.svg$/, '')}`
    const raw = readFileSync(join(iconsDir, file), 'utf8').trim()
    const openTag = raw.match(/^<svg[^>]*>/i)?.[0] ?? ''
    const viewBox = openTag.match(/viewBox="([^"]+)"/)?.[1] ?? '0 0 24 24'
    const rootAttrs = PRESERVED_ATTRS.map((attr) => {
      const m = openTag.match(new RegExp(`\\b${attr}="([^"]+)"`, 'i'))
      if (!m?.[1]) return ''
      const val =
        (attr === 'fill' || attr === 'stroke') && m[1] !== 'none'
          ? 'currentColor'
          : m[1]
      return ` ${attr}="${val}"`
    }).join('')
    const inner = raw
      .replace(/^<svg[^>]*>/i, '')
      .replace(/<\/svg>$/i, '')
      .replace(/<title>[\s\S]*?<\/title>/gi, '')
      .replace(/fill="(?!none)[^"]*"/gi, 'fill="currentColor"')
      .replace(/stroke="(?!none)[^"]*"/gi, 'stroke="currentColor"')
      .trim()
    symbols.push(
      `<symbol id="${id}" viewBox="${viewBox}"${rootAttrs}>${inner}</symbol>`
    )
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">${symbols.join('')}</svg>`
}

async function buildCss(): Promise<string> {
  const styleFiles = ['tokens.css', 'base.css', 'components.css', 'pages.css']
  const combined = styleFiles
    .map((f) => readFileSync(join(SITE_DIR, 'src/styles', f), 'utf8'))
    .join('\n')

  // Minify CSS using Bun's native bundler
  const tmpIn = join(SITE_DIR, '.tmp-site.css')
  writeFileSync(tmpIn, combined, 'utf8')
  try {
    const res = await Bun.build({
      entrypoints: [tmpIn],
      minify: true,
      target: 'browser',
      external: ['/fonts/*'],
    })
    if (!res.success || !res.outputs[0]) {
      throw new Error(
        `CSS build failed: ${res.logs.map((l) => l.message).join('\n')}`
      )
    }
    const cssText = await res.outputs[0].text()
    const hash = shortHash(cssText)
    const fileName = `site.${hash}.css`
    writeFileSync(join(ASSETS_DIR, fileName), cssText, 'utf8')
    return `/assets/${fileName}`
  } finally {
    rmSync(tmpIn, { force: true })
  }
}

async function buildSingleJs(
  name: string,
  file: string,
  define?: Record<string, string>
): Promise<string> {
  const entryPath = join(SITE_DIR, 'src/client', file)
  const result = await Bun.build({
    entrypoints: [entryPath],
    minify: true,
    target: 'browser',
    format: 'esm',
    splitting: false,
    sourcemap: 'none',
    ...(define ? { define } : {}),
  })
  if (!result.success || !result.outputs[0]) {
    throw new Error(
      `JS build failed for ${name}: ${result.logs.map((l) => l.message).join('\n')}`
    )
  }
  const jsText = await result.outputs[0].text()
  const hash = shortHash(jsText)
  const fileName = `${name}.${hash}.js`
  writeFileSync(join(ASSETS_DIR, fileName), jsText, 'utf8')
  return `/assets/${fileName}`
}

async function buildJsBundles(): Promise<Record<string, string>> {
  const [homeFallback, particlesFallback] = await Promise.all([
    buildSingleJs('webgl-fallback', 'webgl.ts'),
    buildSingleJs('webgl-particles-fallback', 'webgl-particles.ts'),
  ])

  const define = {
    __WEBGL_HOME_FALLBACK__: JSON.stringify(homeFallback),
    __WEBGL_PARTICLES_FALLBACK__: JSON.stringify(particlesFallback),
  }

  const entries = [
    ['shell', 'shell-entry.ts'],
    ['home', 'home.ts'],
    ['showcase', 'showcase.ts'],
    ['forms-templates', 'forms-templates.ts'],
    ['examples', 'examples.ts'],
  ] as const

  const outMap: Record<string, string> = {}
  const built = await Promise.all(
    entries.map(
      async ([name, file]) =>
        [name, await buildSingleJs(name, file, define)] as const
    )
  )
  for (const [name, href] of built) {
    outMap[name] = href
  }
  return outMap
}

function verifyOutput(emittedHtml: string[]): void {
  const assetFiles = new Set(readdirSync(ASSETS_DIR).map((f) => `/assets/${f}`))
  for (const rel of emittedHtml) {
    const html = readFileSync(join(DIST_DIR, rel), 'utf8')
    if (!/<title>[^<]+<\/title>/.test(html)) {
      throw new Error(`Packager check failed: missing <title> in ${rel}`)
    }
    if (!/<meta name="description" content="[^"]+"/.test(html)) {
      throw new Error(`Packager check failed: missing description in ${rel}`)
    }
    for (const m of html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)) {
      const ref = m[1]
      if (ref && !assetFiles.has(ref)) {
        throw new Error(
          `Packager check failed: broken asset ref ${ref} in ${rel}`
        )
      }
    }
  }
}

async function main(): Promise<void> {
  const t0 = performance.now()
  rmSync(DIST_DIR, { recursive: true, force: true })
  mkdirSync(ASSETS_DIR, { recursive: true })

  // Copy static assets
  cpSync(join(SITE_DIR, 'public'), DIST_DIR, { recursive: true })

  // Write SVG icon sprite
  writeRoute('icons.svg', buildIconSprite())

  // Fetch live showcase & metrics data in parallel
  const [showcaseRes, submitOptions, sponsorsRes, ghRepo, npmRes] =
    await Promise.all([
      fetchJson<{ results: ShowcaseEntry[] }>(`${SHOWCASE_API}/showcase`, {
        results: [],
      }),
      fetchJson<SubmitOptions>(`${SHOWCASE_API}/submit/options`, {
        features: ['Horizontal', 'Infinite', 'Snap', 'Template', 'Touch'],
        technologies: ['Framer', 'React', 'Svelte', 'Vue', 'WebGL', 'Webflow'],
        categories: [
          'Agency',
          'Art',
          'Brand',
          'Ecommerce',
          'Editorial',
          'Portfolio',
        ],
      }),
      fetchJson<{ sponsors: MajorSponsor[] }>(`${SHOWCASE_API}/sponsors`, {
        sponsors: [],
      }),
      fetchJson<{ stargazers_count?: number }>(
        'https://api.github.com/repos/darkroomengineering/lenis',
        {}
      ),
      fetchJson<{ downloads?: number }>(
        'https://api.npmjs.org/downloads/point/last-month/lenis',
        {}
      ),
    ])

  const entries = showcaseRes.results ?? []

  // Build CSS & JS bundles
  const [cssHref, js] = await Promise.all([buildCss(), buildJsBundles()])

  const emittedHtml: string[] = []
  const emitPage = (routePath: string, html: string, md?: string) => {
    let htmlFile: string
    if (routePath === '/') {
      htmlFile = 'index.html'
    } else if (routePath.endsWith('.html')) {
      htmlFile = routePath.replace(/^\//, '')
    } else {
      htmlFile = `${routePath.replace(/^\//, '')}/index.html`
    }
    writeRoute(htmlFile, html)
    emittedHtml.push(htmlFile)
    if (md !== undefined) {
      let mdFile: string
      if (routePath === '/') {
        mdFile = 'index.md'
      } else if (routePath.endsWith('.html')) {
        mdFile = routePath.replace(/^\//, '').replace(/\.html$/, '.md')
      } else {
        mdFile = `${routePath.replace(/^\//, '')}.md`
      }
      writeRoute(mdFile, md)
    }
  }

  // 1. Home
  const home = renderHomePage({
    showcase: pickHomeShowcase(entries),
    cssHref,
    jsHref: js.home!,
  })
  emitPage('/', home.html, home.markdown)

  // 2. Showcase listing
  const showcase = renderShowcasePage({
    entries,
    cssHref,
    jsHref: js.showcase!,
  })
  emitPage('/showcase', showcase.html, showcase.markdown)

  // 3. Showcase individual entry pages
  const slugEntries = entries.filter((e) => e.slug && e.slug.trim().length > 0)
  for (const entry of slugEntries) {
    const detail = renderShowcaseEntryPage({
      entry,
      allEntries: entries,
      cssHref,
      jsHref: js.shell!,
    })
    emitPage(`/showcase/${entry.slug}`, detail.html, detail.markdown)
  }

  // 4. Submit
  const submit = renderSubmitPage({
    options: submitOptions,
    cssHref,
    jsHref: js['forms-templates']!,
  })
  emitPage('/showcase/submit', submit.html, submit.markdown)

  // 5. Templates
  const templates = renderTemplatesPage({
    entries,
    cssHref,
    jsHref: js['forms-templates']!,
  })
  emitPage('/templates', templates.html, templates.markdown)

  // 6. Sponsor
  const sponsor = renderSponsorPage({
    githubStars: ghRepo.stargazers_count ?? null,
    npmDownloads: npmRes.downloads ?? null,
    majorSponsors: sponsorsRes.sponsors ?? [],
    githubSponsors: [],
    cssHref,
    jsHref: js['forms-templates']!,
  })
  emitPage('/sponsor', sponsor.html, sponsor.markdown)

  // 7. Privacy, Subscribe, Unsubscribe, 404
  const privacy = renderPrivacyPage({ cssHref, jsHref: js.shell! })
  emitPage('/privacy', privacy.html, privacy.markdown)

  const subscribe = renderSubscribePage({ cssHref, jsHref: js.shell! })
  emitPage('/subscribe', subscribe.html, subscribe.markdown)

  emitPage(
    '/unsubscribe',
    renderUnsubscribePage({ cssHref, jsHref: js['forms-templates']! })
  )

  const notFound = renderNotFoundPage({ cssHref, jsHref: js.shell! })
  emitPage('/404.html', notFound.html, notFound.markdown)

  // 8. Examples (/snap, /examples/slideshow, /examples/sync)
  emitPage('/snap', renderSnapExamplePage({ cssHref, jsHref: js.examples! }))
  emitPage(
    '/examples/slideshow',
    renderSlideshowExamplePage({ cssHref, jsHref: js.examples! })
  )
  emitPage(
    '/examples/sync',
    renderSyncExamplePage({ cssHref, jsHref: js.examples! })
  )

  // 9. Clean-room Playground (/playground/*)
  for (const pg of renderPlaygroundPages({ cssHref, jsHref: js.examples! })) {
    emitPage(pg.route, pg.html)
  }

  // 10. Discovery files (robots.txt, sitemap.xml, llms.txt, llms-full.txt)
  const isPreview =
    process.env.VERCEL_ENV === 'preview' || process.env.NULLA_PREVIEW === '1'
  writeRoute(
    'robots.txt',
    isPreview
      ? 'User-agent: *\nDisallow: /\n'
      : `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /playground/\n\nUser-agent: GPTBot\nAllow: /\n\nUser-agent: ClaudeBot\nAllow: /\n\nUser-agent: PerplexityBot\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`
  )

  const nowIso = new Date().toISOString().slice(0, 10)
  const sitemapUrls = [
    { loc: `${SITE_URL}/`, lastmod: nowIso, priority: '1.0' },
    { loc: `${SITE_URL}/showcase`, lastmod: nowIso, priority: '0.9' },
    { loc: `${SITE_URL}/templates`, lastmod: nowIso, priority: '0.9' },
    { loc: `${SITE_URL}/sponsor`, lastmod: nowIso, priority: '0.8' },
    ...slugEntries.map((e) => ({
      loc: `${SITE_URL}/showcase/${e.slug}`,
      lastmod: (e.updated || e.created || nowIso).slice(0, 10),
      priority: '0.7',
    })),
  ]
  writeRoute(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls
      .map(
        (u) =>
          `  <url><loc>${u.loc}</loc><lastmod>${u.lastmod}</lastmod><priority>${u.priority}</priority></url>`
      )
      .join('\n')}\n</urlset>\n`
  )

  writeRoute(
    'llms.txt',
    `# Lenis

> Lightweight, open-source smooth scroll library by darkroom.engineering.

## Core Pages
- [Home](${SITE_URL}/index.md): Overview, features, and live WebGPU/WebGL scroll choreography.
- [Showcase](${SITE_URL}/showcase.md): Curated gallery of ${entries.length} websites built with Lenis.
- [Templates](${SITE_URL}/templates.md): Hand-curated templates powered by Lenis.
- [Sponsor](${SITE_URL}/sponsor.md): Sponsorship tiers, reach metrics, and partnership inquiry.
- [Privacy](${SITE_URL}/privacy.md): Data handling policy.
- [GitHub Repository](https://github.com/darkroomengineering/lenis): Library source and documentation.
`
  )

  writeRoute(
    'llms-full.txt',
    [
      home.markdown,
      showcase.markdown,
      templates.markdown,
      sponsor.markdown,
      privacy.markdown,
    ].join('\n---\n\n')
  )

  verifyOutput(emittedHtml)

  const elapsed = Math.round(performance.now() - t0)
  console.log(
    `Built ${emittedHtml.length} HTML routes (${slugEntries.length} showcase entries), 1 CSS (${cssHref}), ${Object.keys(js).length} JS bundles in ${elapsed}ms`
  )
}

await main()

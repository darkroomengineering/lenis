import type { ShowcaseCardData } from './showcase'
import { toUtmHref } from './showcase'

export const SITE_URL = 'https://lenis.dev'
export const SOCIAL_IMAGE = `${SITE_URL}/og.png?v=1`

const OPTIMIZABLE_IMAGE_HOSTS = new Set([
  'lenis-api.drkrm.workers.dev',
  'images.ctfassets.net',
  'assets.darkroom.engineering',
  'avatars.githubusercontent.com',
])

const IMAGE_WIDTHS = [384, 640, 828, 1200] as const

export function optimizeImageUrl(
  url: string,
  width = 640,
  quality = 75
): string {
  if (!url || !url.startsWith('http')) return url
  try {
    const parsed = new URL(url)
    if (!OPTIMIZABLE_IMAGE_HOSTS.has(parsed.hostname)) return url
    if (/\.svg$/i.test(parsed.pathname)) return url
    return `/_vercel/image?url=${encodeURIComponent(url)}&w=${width}&q=${quality}`
  } catch {
    return url
  }
}

export function renderOptimizedImg(opts: {
  src: string
  alt: string
  width?: number
  sizes?: string
  className?: string
  priority?: boolean
}): string {
  const width = opts.width ?? 640
  const optimized = optimizeImageUrl(opts.src, width)
  const isOptimized = optimized !== opts.src
  const srcset = isOptimized
    ? IMAGE_WIDTHS.map((w) => `${optimizeImageUrl(opts.src, w)} ${w}w`).join(
        ', '
      )
    : ''
  const cls = opts.className ? ` class="${escapeHtml(opts.className)}"` : ''
  const srcsetAttr = srcset
    ? ` srcset="${escapeHtml(srcset)}" sizes="${escapeHtml(opts.sizes ?? '(max-width: 799px) 94vw, 32vw')}"`
    : ''
  const loading = opts.priority
    ? 'loading="eager" fetchpriority="high"'
    : 'loading="lazy"'
  return `<img${cls} src="${escapeHtml(optimized)}"${srcsetAttr} alt="${escapeHtml(opts.alt)}" ${loading} decoding="async" />`
}

export function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data).replaceAll('<', '\\u003c')
}

const ICON_VIEWBOX: Record<
  | 'arrow-diagonal'
  | 'cross'
  | 'github'
  | 'l'
  | 'magnifier'
  | 'mail'
  | 'sponsor',
  string
> = {
  'arrow-diagonal': '0 0 17 17',
  cross: '0 0 20 20',
  github: '0 0 24 24',
  l: '0 0 32 32',
  magnifier: '0 0 20 20',
  mail: '0 0 24 24',
  sponsor: '0 0 24 24',
}

export function iconSvg(
  id:
    | 'arrow-diagonal'
    | 'cross'
    | 'github'
    | 'l'
    | 'magnifier'
    | 'mail'
    | 'sponsor',
  className = 'icon'
): string {
  return `<svg class="${className}" viewBox="${ICON_VIEWBOX[id]}" aria-hidden="true"><use href="/icons.svg#icon-${id}"></use></svg>`
}

export function isExternalHref(href: string): boolean {
  return /^(https?:|mailto:|tel:)/.test(href)
}

export function linkAttrs(href: string): string {
  if (isExternalHref(href)) {
    return `href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer"`
  }
  return `href="${escapeHtml(href)}"`
}

export interface ButtonRenderOptions {
  label: string
  href?: string
  type?: 'button' | 'submit'
  icon?: 'arrow-diagonal' | 'github' | 'mail' | 'sponsor'
  arrow?: boolean
  small?: boolean
  className?: string
  id?: string
  attrs?: string
}

export function renderButton(opts: ButtonRenderOptions): string {
  const classes = [
    'dr-button',
    'cta',
    opts.small ? 'dr-button--small' : '',
    opts.className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  const arrowHtml = opts.arrow
    ? iconSvg('arrow-diagonal', 'icon dr-button__arrow')
    : ''
  const iconHtml = opts.icon
    ? `<span class="dr-button__icon">${iconSvg(opts.icon)}</span>`
    : ''
  const inner = `${iconHtml}<span class="dr-button__text"><span class="dr-button__label dr-button__label--primary">${escapeHtml(opts.label)}${arrowHtml}</span><span class="dr-button__label dr-button__label--hover" aria-hidden="true">${escapeHtml(opts.label)}${arrowHtml}</span></span>`

  const idAttr = opts.id ? ` id="${escapeHtml(opts.id)}"` : ''
  const extra = opts.attrs ? ` ${opts.attrs}` : ''
  if (opts.href) {
    return `<a ${linkAttrs(opts.href)} class="${classes}"${idAttr}${extra}>${inner}</a>`
  }
  return `<button type="${opts.type ?? 'button'}" class="${classes}"${idAttr}${extra}>${inner}</button>`
}

export function renderHeader(currentPath: string): string {
  const aria = (p: string) => (currentPath === p ? ' aria-current="page"' : '')
  return `
<div class="header-blur" aria-hidden="true"></div>
<header class="site-header dr-layout-grid-inner">
  <a href="/showcase" class="link cta site-header__nav-link site-header__nav-link--left"${aria('/showcase')}>Showcase</a>
  <a href="/templates" class="link cta site-header__nav-link site-header__nav-link--left"${aria('/templates')}>Templates</a>
  <a href="/showcase/submit" class="link cta site-header__nav-link site-header__nav-link--left"${aria('/showcase/submit')}>Submit</a>
  <div class="site-header__logo-wrap">
    <a href="/" class="site-header__logo" aria-label="Lenis home">${iconSvg('l', 'icon')}</a>
  </div>
  <a href="https://github.com/darkroomengineering/lenis/blob/main/README.md" target="_blank" rel="noopener noreferrer" class="link cta site-header__nav-link site-header__nav-link--doc">Documentation</a>
  <a href="/sponsor" class="link cta site-header__nav-link site-header__nav-link--sponsor"${aria('/sponsor')}>Sponsor</a>
  <button type="button" class="site-header__burger" id="mobile-menu-toggle" aria-label="Open menu" aria-expanded="false" aria-controls="mobile-menu">
    <span class="site-header__burger-bars" aria-hidden="true"><span></span><span></span></span>
  </button>
</header>
<nav id="mobile-menu" class="mobile-menu" aria-label="Mobile navigation" hidden>
  <a href="/showcase" class="link h3">Showcase</a>
  <a href="/templates" class="link h3">Templates</a>
  <a href="/showcase/submit" class="link h3">Submit</a>
  <a href="https://github.com/darkroomengineering/lenis/blob/main/README.md" target="_blank" rel="noopener noreferrer" class="link h3">Documentation</a>
  <a href="/sponsor" class="link h3">Sponsor</a>
</nav>`
}

export function renderFooter(theme: 'dark' | 'light' = 'dark'): string {
  return `
<footer class="site-footer" data-theme="${theme}" data-snap-footer>
  <div class="dr-layout-grid site-footer__desktop">
    <p class="h1 site-footer__line site-footer__line--start">Lenis is <br /><span class="contrast">Open source</span></p>
    <p class="h1 site-footer__line site-footer__line--end">open to features <br />and sponsors</p>
    ${renderButton({ label: 'Become a sponsor', href: '/sponsor', icon: 'sponsor', className: 'site-footer__cta' })}
  </div>
  <div class="dr-layout-block site-footer__mobile">
    <p class="h1 site-footer__top">Lenis is <br /><span class="contrast">Open source</span></p>
    <p class="h1 site-footer__bottom-copy">open to features <br />and sponsors</p>
    ${renderButton({ label: 'Become a sponsor', href: '/sponsor', icon: 'sponsor' })}
  </div>
  <div class="site-footer__bar">
    <div class="site-footer__links">
      <a class="link p-xs" href="https://github.com/darkroomengineering/lenis" target="_blank" rel="noopener noreferrer">GitHub</a>
      <a class="link p-xs" href="https://twitter.com/LenisSmooth" target="_blank" rel="noopener noreferrer">X</a>
      <a class="link p-xs" href="https://www.linkedin.com/company/lenis-smooth" target="_blank" rel="noopener noreferrer">LinkedIn</a>
      <a class="link p-xs" href="mailto:clement@lenis.dev">Mail</a>
      <a class="link p-xs desktop-only" href="https://darkroom.engineering/" target="_blank" rel="noopener noreferrer">darkroom.engineering</a>
    </div>
    <a class="link p-xs site-footer__privacy" href="/privacy">Privacy</a>
  </div>
</footer>`
}

export function renderNewsletter(className = ''): string {
  return `
<div class="newsletter-wrap ${className}">
  <form class="newsletter-form p-r" data-newsletter-form novalidate>
    <label class="sr-only" for="nl-email">Email address</label>
    <input id="nl-email" class="newsletter-form__input" type="email" name="email" placeholder="Enter your email" autocomplete="email" required />
    <button class="newsletter-form__submit cta" type="submit"><span>Subscribe</span></button>
  </form>
  <p class="newsletter-form__error" data-newsletter-error hidden role="alert"></p>
</div>`
}

export function renderShowcaseCard(
  card: ShowcaseCardData,
  opts: {
    className?: string
    featured?: boolean
    priority?: boolean
    previewPurchase?: boolean
    viewTransitionName?: string
  } = {}
): string {
  const classes = [
    'showcase-card',
    opts.featured ? 'showcase-card--featured' : '',
    opts.className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  const vtStyle = opts.viewTransitionName
    ? ` style="view-transition-name:${escapeHtml(opts.viewTransitionName)}"`
    : ''

  const imgSizes = opts.featured
    ? '(max-width: 799px) 94vw, 48vw'
    : '(max-width: 799px) 94vw, 32vw'
  const imgWidth = opts.featured ? 828 : 640

  let mediaHtml = ''
  if (card.thumbnailType === 'image' && card.thumbnail) {
    mediaHtml = renderOptimizedImg({
      src: card.thumbnail,
      alt: card.title,
      width: imgWidth,
      sizes: imgSizes,
      priority: opts.priority,
    })
  } else if (card.thumbnail) {
    const posterHtml = card.poster
      ? renderOptimizedImg({
          src: card.poster,
          alt: card.title,
          width: imgWidth,
          sizes: imgSizes,
          className: 'showcase-card__poster',
          priority: opts.priority,
        })
      : ''
    mediaHtml = `${posterHtml}<video data-lazy-video${opts.priority ? ' data-priority="1"' : ''} data-src="${escapeHtml(card.thumbnail)}" muted loop playsinline preload="none"></video>`
  }

  const previewAttrs =
    opts.previewPurchase && card.purchase
      ? ` data-preview-href="${escapeHtml(card.href)}" data-preview-purchase="${escapeHtml(card.purchase)}" data-preview-title="${escapeHtml(card.title)}"`
      : ''

  const creditsHtml = card.credits
    .map((c, i) => {
      const sep = i < card.credits.length - 1 ? '<span>,&nbsp;</span>' : ''
      if (c.url) {
        return `<span><a ${linkAttrs(toUtmHref(c.url))}>${escapeHtml(c.name)}</a>${sep}</span>`
      }
      return `<span><span>${escapeHtml(c.name)}</span>${sep}</span>`
    })
    .join('')

  return `
<article class="${classes}"${vtStyle} data-card-id="${escapeHtml(card.id)}">
  <a ${linkAttrs(card.href)} class="showcase-card__media-link" aria-label="${escapeHtml(card.title)}"${previewAttrs}>
    <div class="showcase-card__aspect">${mediaHtml}</div>
    ${card.sponsored ? '<span class="showcase-card__badge p-xs">Featured</span>' : ''}
    <span class="showcase-card__arrow" aria-hidden="true">${iconSvg('arrow-diagonal')}</span>
  </a>
  <div class="showcase-card__meta">
    <a ${linkAttrs(card.href)} class="showcase-card__title p"${previewAttrs}>${escapeHtml(card.title)}</a>
    <div class="showcase-card__credits p-r">${creditsHtml}</div>
  </div>
</article>`
}

export interface DocumentOptions {
  title: string
  description: string
  path: string
  cssHref: string
  jsHref?: string
  theme?: 'dark' | 'light'
  overlayHeader?: boolean
  webgl?: 'arm' | 'particles' | 'none'
  bodyHtml: string
  standalone?: boolean
  ogImage?: string
  noindex?: boolean
  jsonLd?: Record<string, unknown> | Record<string, unknown>[]
  headExtra?: string
  bodyAttrs?: string
}

export function renderDocument(opts: DocumentOptions): string {
  const theme = opts.theme ?? 'dark'
  const canonicalUrl = `${SITE_URL}${opts.path === '/' ? '' : opts.path}`
  const ogImage = opts.ogImage || SOCIAL_IMAGE
  const jsonLdHtml = opts.jsonLd
    ? `<script type="application/ld+json">${safeJsonForScript(opts.jsonLd)}</script>`
    : ''

  const webglHtml =
    opts.webgl && opts.webgl !== 'none'
      ? `<div class="webgl-backdrop"><canvas id="lenis-webgl" data-webgl-mode="${opts.webgl}" aria-hidden="true"></canvas></div>`
      : ''

  const chromeHtml = opts.standalone
    ? opts.bodyHtml
    : `
<a class="skip-link" href="#main-content">Skip to content</a>
<div class="scroll-progress" aria-hidden="true"><div class="scroll-progress__bar" id="scroll-progress"></div></div>
<div class="custom-cursor" id="custom-cursor" aria-hidden="true"></div>
<div class="site-layout${opts.overlayHeader ? ' site-layout--overlay-header' : ''}" id="site-layout" data-theme="${theme}">
  ${webglHtml}
  ${renderHeader(opts.path)}
  <main id="main-content">${opts.bodyHtml}</main>
  ${renderFooter(theme)}
</div>`

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(opts.title)}</title>
  <meta name="description" content="${escapeHtml(opts.description)}" />
  <meta name="theme-color" content="#000000" />
  <meta name="is-agentic-site-type" content="software-library-showcase" />
  ${opts.noindex ? '<meta name="robots" content="noindex, nofollow" />' : `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`}
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Lenis" />
  <meta property="og:title" content="${escapeHtml(opts.title)}" />
  <meta property="og:description" content="${escapeHtml(opts.description)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:image" content="${escapeHtml(ogImage)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:site" content="@LenisSmooth" />
  <meta name="twitter:title" content="${escapeHtml(opts.title)}" />
  <meta name="twitter:description" content="${escapeHtml(opts.description)}" />
  <meta name="twitter:image" content="${escapeHtml(ogImage)}" />
  <link rel="icon" href="/favicon.ico" sizes="any" />
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
  <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <link rel="manifest" href="/site.webmanifest" />
  <link rel="preload" href="/fonts/anton-400.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="preload" href="/fonts/panchang-700.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="preload" href="/fonts/roboto-var.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="stylesheet" href="${escapeHtml(opts.cssHref)}" />
  ${opts.jsHref ? `<script type="module" src="${escapeHtml(opts.jsHref)}"></script>` : ''}
  ${jsonLdHtml}
  ${opts.headExtra ?? ''}
  <style>.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}</style>
</head>
<body data-theme="${theme}"${opts.bodyAttrs ? ` ${opts.bodyAttrs}` : ''}>
${chromeHtml}
</body>
</html>`
}

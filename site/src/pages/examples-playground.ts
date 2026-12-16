import { renderDocument } from '../lib/html'

export function renderSnapExamplePage(opts: {
  cssHref: string
  jsHref: string
}): string {
  const sections = [
    ['150vh', '#ff98a2'],
    ['50vh', '#d585a9'],
    ['80vh', '#a378a4'],
    ['150vh', '#726a93'],
  ] as const

  const bodyHtml = `
<main style="background:#000" data-example="snap">
  <a href="/" class="p-xs" style="position:fixed;top:16px;left:16px;z-index:20;mix-blend-difference:normal;color:#fff">← Lenis</a>
  ${sections
    .map(
      ([h, bg], i) =>
        `<section data-snap-section="${i}" style="height:${h};padding:24px;${i < sections.length - 1 ? 'margin-bottom:-24px;' : ''}"><div style="background:${bg};height:100%;width:100%;border-radius:16px"></div></section>`
    )
    .join('')}
</main>`

  return renderDocument({
    title: 'Snap Example – Lenis',
    description: 'Interactive Lenis Snap scroll snapping demo.',
    path: '/snap',
    cssHref: opts.cssHref,
    jsHref: opts.jsHref,
    theme: 'dark',
    standalone: true,
    bodyHtml,
  })
}

export function renderSlideshowExamplePage(opts: {
  cssHref: string
  jsHref: string
}): string {
  const slides = [
    {
      color: '#255bec',
      fg: '#efefef',
      screens: 1,
      caption: 'One flick, one slide — however hard you flick.',
    },
    {
      color: '#f6c74d',
      fg: '#0e0e0e',
      screens: 1,
      caption:
        'directional mode: the gesture picks the next slide, not the distance.',
    },
    {
      color: '#b49df8',
      fg: '#0e0e0e',
      screens: 3,
      caption: 'Three viewports tall — snaps to its top, then to its bottom.',
    },
    {
      color: '#ea6e38',
      fg: '#efefef',
      screens: 1,
      caption:
        'lock: the snap fires on pick, and input is ignored until it lands.',
    },
    {
      color: '#0e0e0e',
      fg: '#efefef',
      screens: 1,
      caption:
        'Still a real scroll container: scrollbar, anchors, keyboard, reduced-motion.',
    },
  ]

  const bodyHtml = `
<main data-example="slideshow">
  <a href="/" style="position:fixed;top:16px;left:16px;z-index:10;font-family:var(--font-roboto);font-size:14px;color:#fff;mix-blend-mode:difference">← Lenis</a>
  <div id="slideshow-dots" style="position:fixed;right:16px;top:50%;transform:translateY(-50%);z-index:10;display:flex;flex-direction:column;gap:12px;pointer-events:none;mix-blend-mode:difference">
    ${slides.map((_, i) => `<span data-dot="${i}" style="width:8px;height:8px;border-radius:50%;background:#fff;opacity:${i === 0 ? 1 : 0.3};transition:opacity 300ms"></span>`).join('')}
  </div>
  ${slides
    .map(
      (s, i) => `
    <section data-slide="${i}" data-screens="${s.screens}" style="height:${s.screens * 100}svh;background:${s.color};color:${s.fg};display:flex;flex-direction:column;align-items:center;justify-content:${s.screens > 1 ? 'space-between' : 'center'};padding:48px 24px">
      <div style="height:100svh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px">
        <span style="font-family:var(--font-anton);font-size:16vw;line-height:0.8">${String(i + 1).padStart(2, '0')}</span>
        <p style="font-family:var(--font-roboto);font-size:14px;max-width:32ch;text-align:center">${s.caption}</p>
      </div>
      ${
        s.screens > 1
          ? `<div><p style="font-family:var(--font-roboto);font-size:14px;opacity:0.6">↓ keep scrolling ↓</p></div>
             <div style="height:100svh;display:flex;align-items:center"><p style="font-family:var(--font-roboto);font-size:14px">bottom edge — snap point 2 of 2</p></div>`
          : ''
      }
    </section>`
    )
    .join('')}
</main>`

  return renderDocument({
    title: 'Slideshow Example – Lenis',
    description: 'Directional locked slideshow demo powered by lenis/snap.',
    path: '/examples/slideshow',
    cssHref: opts.cssHref,
    jsHref: opts.jsHref,
    theme: 'dark',
    standalone: true,
    bodyHtml,
  })
}

export function renderSyncExamplePage(opts: {
  cssHref: string
  jsHref: string
}): string {
  const tiles = (ghost: boolean) =>
    Array.from(
      { length: 6 },
      (_, i) =>
        `<section style="display:flex;height:100svh;align-items:center;justify-content:center"><div style="width:120px;height:120px;display:flex;align-items:center;justify-content:center;font-family:var(--font-anton);font-size:64px;${ghost ? 'border:4px solid var(--color-pink)' : 'background:#fff;color:#000'}">${ghost ? '' : String(i + 1).padStart(2, '0')}</div></section>`
    ).join('')

  const bodyHtml = `
<main data-example="sync" style="background:#000;color:#fff">
  <div id="sync-column" style="margin-left:auto;width:50%">${tiles(false)}</div>
  <div style="pointer-events:none;position:fixed;inset:0;display:flex;overflow:hidden">
    <div id="native-ghost" style="width:50%;will-change:transform">${tiles(true)}</div>
    <div id="sync-ghost" style="width:50%;will-change:transform">${tiles(true)}</div>
  </div>
  <div style="pointer-events:none;position:fixed;inset:0 0 auto 0;display:flex;font-family:var(--font-roboto);font-size:14px;mix-blend-mode:difference">
    <div style="width:50%;padding:16px"><strong>native scroll</strong><p style="max-width:26ch;opacity:.6;margin-top:4px">This column scrolls on the compositor. The outline is placed from JS in the scroll event, a frame later.</p></div>
    <div style="width:50%;padding:16px"><strong>lenis/sync</strong><p style="max-width:26ch;opacity:.6;margin-top:4px">sync pins this column and moves it from JS in that same event, so it lands with its outline, on the same frame.</p></div>
  </div>
  <div style="pointer-events:none;position:fixed;inset:auto 0 0 0;display:flex;justify-content:space-between;padding:16px;font-family:var(--font-roboto);font-size:14px;mix-blend-mode:difference">
    <a href="/" style="pointer-events:auto">← Lenis</a>
    <p style="opacity:.6">one scroll · solid: DOM · outline: JS layer</p>
  </div>
</main>`

  return renderDocument({
    title: 'Sync Example – Lenis',
    description: 'Split-screen comparison of native scroll vs lenis/sync.',
    path: '/examples/sync',
    cssHref: opts.cssHref,
    jsHref: opts.jsHref,
    theme: 'dark',
    standalone: true,
    bodyHtml,
  })
}

const PLAYGROUND_LINKS = [
  ['/playground', 'Index'],
  ['/playground/core', 'Core'],
  ['/playground/snap', 'Snap'],
  ['/playground/horizontal', 'Horizontal'],
  ['/playground/infinite', 'Infinite'],
  ['/playground/nested-smooth', 'Nested Smooth'],
  ['/playground/anchor-special-chars', 'Anchors'],
  ['/playground/scroll-margin', 'Scroll Margin'],
  ['/playground/touch-debug', 'Touch Debug'],
  ['/', '← Lenis.dev'],
] as const

function pgNav(current: string): string {
  return `<nav class="pg-nav" aria-label="Playground navigation">${PLAYGROUND_LINKS.map(
    ([href, label]) =>
      `<a href="${href}"${current === href ? ' aria-current="page"' : ''}>${label}</a>`
  ).join('')}</nav>`
}

const LOREM = Array.from(
  { length: 24 },
  (_, i) =>
    `<p style="margin-bottom:24px;opacity:0.85"><strong>Block ${String(i + 1).padStart(2, '0')}</strong> — Lenis normalizes wheel, trackpad, and touch inertia while preserving native accessibility, scrollbars, sticky positioning, and keyboard navigation across every browser.</p>`
).join('')

export function renderPlaygroundPages(opts: {
  cssHref: string
  jsHref: string
}): Array<{ route: string; html: string }> {
  const wrap = (route: string, title: string, mode: string, inner: string) => ({
    route,
    html: renderDocument({
      title: `${title} – Lenis Playground`,
      description: `Lenis clean-room library playground: ${title}`,
      path: route,
      cssHref: opts.cssHref,
      jsHref: opts.jsHref,
      theme: 'dark',
      standalone: true,
      noindex: true,
      bodyHtml: `${pgNav(route)}<main data-playground="${mode}" style="padding-top:64px;font-family:var(--font-roboto)">${inner}</main>`,
    }),
  })

  return [
    wrap(
      '/playground',
      'Playground',
      'index',
      `<section class="dr-layout-block" style="padding-block:64px">
        <h1 class="h2" style="margin-bottom:16px">Lenis Playground</h1>
        <p class="p" style="color:var(--theme-secondary-50);margin-bottom:32px">Clean-room Nulla test benches exercising our zero-dependency <code>packages/core</code> and <code>packages/snap</code> builds directly.</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px">
          ${PLAYGROUND_LINKS.slice(1, -1)
            .map(
              ([href, label]) =>
                `<a href="${href}" style="padding:24px;border:1px solid rgba(255,152,162,0.35);border-radius:12px;display:flex;justify-content:space-between;align-items:center"><span class="h4">${label}</span><span class="contrast">→</span></a>`
            )
            .join('')}
        </div>
      </section>`
    ),
    wrap(
      '/playground/core',
      'Core',
      'core',
      `<div style="position:fixed;bottom:16px;right:16px;z-index:200;background:rgba(0,0,0,0.88);border:1px solid var(--color-pink);border-radius:12px;padding:12px;font-family:monospace;font-size:12px;display:flex;flex-direction:column;gap:8px;max-width:300px">
        <div id="pg-hud">scroll: 0 | velocity: 0 | isScrolling: false</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">
          <button type="button" data-action="top" class="filter-pill">Top</button>
          <button type="button" data-action="center" class="filter-pill">Center</button>
          <button type="button" data-action="bottom" class="filter-pill">Bottom</button>
          <button type="button" data-action="stop" class="filter-pill">Stop</button>
          <button type="button" data-action="start" class="filter-pill">Start</button>
          <button type="button" data-action="lock" class="filter-pill">Lock</button>
          <button type="button" data-action="unlock" class="filter-pill">Unlock</button>
        </div>
      </div>
      <div class="dr-layout-block" style="padding-block:48px">
        <h1 class="h2" id="top-anchor" style="margin-bottom:24px">Core Sandbox</h1>
        <p style="margin-bottom:24px"><a href="#mid-anchor" class="link contrast">Jump to #mid-anchor</a> · <a href="#bottom-anchor" class="link contrast">Jump to #bottom-anchor</a></p>
        <div style="height:240px;overflow-y:auto;border:1px solid var(--color-pink);border-radius:12px;padding:16px;margin-bottom:32px">
          <h2 class="p-s contrast" style="margin-bottom:12px">Nested vertical scroller</h2>${LOREM.slice(0, 1400)}
        </div>
        ${LOREM}
        <h2 id="mid-anchor" class="h3 contrast" style="margin-block:32px">Middle Anchor</h2>
        ${LOREM}
        <h2 id="bottom-anchor" class="h3 contrast" style="margin-block:32px">Bottom Anchor</h2>
      </div>`
    ),
    wrap(
      '/playground/snap',
      'Snap',
      'snap',
      `<div style="display:flex;flex-direction:column">
        ${['#ff98a2', '#d585a9', '#a378a4', '#726a93', '#255bec', '#111111']
          .map(
            (bg, i) =>
              `<section data-pg-snap style="height:100svh;background:${bg};color:${i < 2 ? '#000' : '#fff'};display:flex;align-items:center;justify-content:center"><span class="h1">0${i + 1}</span></section>`
          )
          .join('')}
      </div>`
    ),
    wrap(
      '/playground/horizontal',
      'Horizontal',
      'horizontal',
      `<div style="display:flex;width:400vw;height:calc(100svh - 64px);align-items:center">
        ${[1, 2, 3, 4]
          .map(
            (n) =>
              `<section style="width:100vw;height:100%;display:flex;align-items:center;justify-content:center;border-right:1px solid rgba(255,152,162,0.3)"><span class="h1 contrast">0${n}</span></section>`
          )
          .join('')}
      </div>`
    ),
    wrap(
      '/playground/infinite',
      'Infinite',
      'infinite',
      `<div class="dr-layout-block" style="padding-block:48px">
        <h1 class="h2" style="margin-bottom:24px">Infinite Scroll</h1>
        ${LOREM}${LOREM}
      </div>`
    ),
    wrap(
      '/playground/nested-smooth',
      'Nested Smooth',
      'nested-smooth',
      `<div class="dr-layout-block" style="padding-block:48px">
        <h1 class="h2" style="margin-bottom:16px">Nested Smooth Scroll</h1>
        <p class="p" style="margin-bottom:24px;opacity:.7">allowNestedScroll: 'smooth' adopts inner scrollers on first wheel.</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:24px;margin-bottom:48px">
          <div style="height:260px;overflow-y:auto;border:1px solid var(--color-pink);border-radius:12px;padding:16px"><h2 class="p-s contrast" style="margin-bottom:8px">Adopted vertical</h2>${LOREM.slice(0, 1800)}</div>
          <div data-lenis-prevent style="height:260px;overflow-y:auto;border:1px solid #8c8c8c;border-radius:12px;padding:16px"><h2 class="p-s" style="margin-bottom:8px">data-lenis-prevent (native)</h2>${LOREM.slice(0, 1800)}</div>
          <div style="height:260px;overflow-x:auto;border:1px solid var(--color-pink);border-radius:12px;padding:16px"><div style="width:900px"><h2 class="p-s contrast" style="margin-bottom:8px">Adopted horizontal</h2><p>Scroll horizontally inside this container to verify horizontal adoption without hijacking vertical page scroll.</p></div></div>
        </div>
        ${LOREM}
      </div>`
    ),
    wrap(
      '/playground/anchor-special-chars',
      'Anchor Special Chars',
      'anchors',
      `<div class="dr-layout-block" style="padding-block:48px">
        <h1 class="h2" id="top" style="margin-bottom:24px">Anchor Special Characters</h1>
        <p style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:48px">
          <a href="#footnote-†" class="link contrast">#footnote-†</a>
          <a href="#a*b" class="link contrast">#a*b</a>
          <a href="#with%20space" class="link contrast">#with space</a>
          <a href="#about" class="link contrast">#about</a>
        </p>
        ${LOREM}
        <h2 id="footnote-†" class="h3 contrast" style="margin-block:48px">#footnote-†</h2>
        ${LOREM.slice(0, 1200)}
        <h2 id="a*b" class="h3 contrast" style="margin-block:48px">#a*b</h2>
        ${LOREM.slice(0, 1200)}
        <h2 id="with space" class="h3 contrast" style="margin-block:48px">#with space</h2>
        ${LOREM.slice(0, 1200)}
        <h2 id="about" class="h3 contrast" style="margin-block:48px">#about</h2>
        <p style="margin-bottom:40vh"><a href="#top" class="link contrast">Back to #top</a></p>
      </div>`
    ),
    wrap(
      '/playground/scroll-margin',
      'Scroll Margin',
      'scroll-margin',
      `<style>html{scroll-padding-top:10vh}#with-margin{scroll-margin-top:5vw}</style>
      <div class="dr-layout-block" style="padding-block:48px">
        <h1 class="h2" style="margin-bottom:24px">Scroll Margin & Padding</h1>
        <p style="display:flex;gap:16px;margin-bottom:48px">
          <a href="#with-margin" class="link contrast">Jump to #with-margin</a>
          <a href="#with-offset" class="link contrast">Jump to #with-offset</a>
        </p>
        ${LOREM}
        <h2 id="with-margin" class="h3 contrast" style="margin-block:48px;border-top:2px solid var(--color-pink);padding-top:12px">#with-margin (scroll-margin-top: 5vw + scroll-padding-top: 10vh)</h2>
        ${LOREM}
        <h2 id="with-offset" class="h3 contrast" style="margin-block:48px;border-top:2px solid var(--color-pink);padding-top:12px">#with-offset</h2>
        <div style="height:60vh"></div>
      </div>`
    ),
    wrap(
      '/playground/touch-debug',
      'Touch Debug',
      'touch-debug',
      `<div class="dr-layout-block" style="padding-block:48px">
        <h1 class="h2" style="margin-bottom:16px">Touch Debug</h1>
        <pre id="touch-log" style="padding:16px;border:1px solid var(--color-pink);border-radius:12px;margin-bottom:24px;min-height:100px">Touch events will appear here…</pre>
        <p class="p" style="user-select:text;-webkit-user-select:text">Select this text on iOS or Android to verify touch-selection handle behavior without Lenis interfering.</p>
      </div>`
    ),
  ]
}

import {
  renderButton,
  renderDocument,
  renderShowcaseCard,
  SITE_URL,
} from '../lib/html'
import type { ShowcaseCardData } from '../lib/showcase'
import { renderWordmarkSvg } from '../lib/wordmark'

interface FeatureCardItem {
  textHtml: string
  href?: string
}

const FEATURE_CARDS: readonly FeatureCardItem[] = [
  { textHtml: 'One line setup — new Lenis()' },
  {
    textHtml: 'No-code with the Framer plugin',
    href: 'https://framer.link/cHWxQZf',
  },
  {
    textHtml: 'Scroll snapping with lenis/snap',
    href: 'https://github.com/darkroomengineering/lenis/blob/main/packages/snap/README.md',
  },
  { textHtml: 'Attach Lenis to any element' },
  { textHtml: 'Scroll horizontally and vertically' },
  { textHtml: 'Infinite scrolling' },
  { textHtml: 'Lightweight <br /> (under 1kb core)' },
]

export function renderHomePage(opts: {
  showcase: ShowcaseCardData[]
  cssHref: string
  jsHref: string
}): { html: string; markdown: string } {
  const slidesHtml = opts.showcase
    .map((card) =>
      renderShowcaseCard(card, {
        className: 'hslides-item',
        priority: false,
      })
    )
    .join('')

  const featureCardsHtml = FEATURE_CARDS.map((card, idx) => {
    const body = `<p class="h2 contrast">${String(idx + 1).padStart(2, '0')}</p>
      <p class="h4">${card.textHtml}</p>`
    return card.href
      ? `<a class="features-card-wrap feature-card feature-card--link" href="${card.href}" target="_blank" rel="noopener noreferrer" style="--i:${idx}" data-feature-card="${idx}">${body}</a>`
      : `<div class="features-card-wrap feature-card" style="--i:${idx}" data-feature-card="${idx}">${body}</div>`
  }).join('')

  const bodyHtml = `
<div class="home-intro" id="home-intro" aria-hidden="true">
  <div class="home-intro__inner">
    ${renderWordmarkSvg('lns', 'var(--color-black)', 'home-intro__lns', true)}
    ${renderWordmarkSvg('ei', 'var(--color-black)', 'home-intro__ei', true)}
  </div>
</div>

<section class="home-hero" id="home-hero" data-snap-hero>
  <div class="dr-layout-grid-inner">
    <div class="home-hero__title-wrap">
      ${renderWordmarkSvg('lns', 'var(--color-pink)', 'home-hero__lns')}
      ${renderWordmarkSvg('ei', 'var(--color-pink)', 'home-hero__ei')}
    </div>
    <span class="home-hero__sub">
      <div class="hero-reveal"><h2 class="h3">Smooth Scroll</h2></div>
    </span>
  </div>

  <div class="dr-layout-grid home-hero__bottom">
    <div class="home-hero__scroll-hint">
      <div class="home-hero__scroll-hint-text">
        <div class="hero-reveal"><p>scroll</p></div>
        <div class="hero-reveal"><p>to explore</p></div>
      </div>
    </div>
    <h1 class="home-hero__tagline p-s">
      <div class="hero-reveal"><p class="p-s">The smooth scroll library</p></div>
      <div class="hero-reveal"><p class="p-s">by <a class="underline" href="https://darkroom.engineering" target="_blank" rel="noopener noreferrer">darkroom.engineering</a></p></div>
    </h1>
    ${renderButton({
      label: 'documentation',
      href: 'https://github.com/darkroomengineering/lenis/blob/main/README.md',
      icon: 'github',
      className: 'home-hero__cta-doc',
    })}
    ${renderButton({
      label: 'showcase',
      href: '/showcase',
      icon: 'arrow-diagonal',
      className: 'home-hero__cta-showcase',
    })}
  </div>
</section>

<section class="home-why">
  <div class="dr-layout-grid">
    <h2 class="h2 home-why__title appear-title" data-appear-title>
      <span class="appear-title__line"><span class="appear-title__inner">Why smooth</span></span>
      <span class="appear-title__line"><span class="appear-title__inner">scroll?</span></span>
    </h2>
    <aside class="home-why__list" data-threshold-why>
      <div>
        <p class="p">Smooth scroll used to be a hard sell — hacky, heavy, inaccessible. Not anymore. Lenis settled the debate and quietly became the standard behind some of the web’s most ambitious work. Here’s what it unlocks for your sites.</p>
      </div>
      <div>
        <h3 class="h4">Create more immersive interfaces</h3>
        <p class="p">Unlock the creative potential and impact of your web experiences. Smoothing the scroll pulls users into the flow of the experience that feels so substantial that they forget they’re navigating a web page.</p>
      </div>
      <div>
        <h3 class="h4">One feel, every input</h3>
        <p class="p">Wheel, trackpad, or touch — Lenis gives everyone the same silky scroll. Dial in exactly how heavy, fast, or responsive it should feel, and it stays consistent across every device. Magic!</p>
      </div>
      <div>
        <h3 class="h4">Make your animations flawless</h3>
        <p class="p">Those jumps and delays in scroll-linked animations come from browsers running effects asynchronously with native scroll. Lenis was built to keep WebGL and the DOM perfectly in sync — so everything moves together, frame for frame.</p>
      </div>
      <div>
        <h3 class="h4">Ship it in a single line</h3>
        <p class="p">One call to <code>new Lenis()</code> and you’re done. Prefer no-code? Drop in the Framer plugin. Either way: no CSS transforms, no hijacked scrollbars, no accessibility trade-offs.</p>
      </div>
    </aside>
  </div>
</section>

<section class="home-showcase-section">
  <div class="dr-layout-grid home-showcase-section__head">
    <div class="home-showcase-section__title" data-parallax="-0.5">
      <p class="h2 appear-title" data-appear-title>
        <span class="appear-title__line"><span class="appear-title__inner">Lenis runs</span></span>
        <span class="appear-title__line"><span class="appear-title__inner">the web</span></span>
      </p>
    </div>
    <div class="home-showcase-section__copy" data-parallax="0.5">
      <p class="p">What began as an internal tool for syncing WebGL and the DOM is now the default smooth scroll across the industry — even powering libraries like <a class="contrast semi-bold" href="https://github.com/locomotivemtl/locomotive-scroll" target="_blank" rel="noopener noreferrer">Locomotive Scroll</a>. The smoothness was a happy accident. So we open-sourced the whole thing.</p>
    </div>
  </div>
  <div class="hslides-outer" data-threshold-cards data-hslides>
    <div class="hslides-sticky">
      <div class="hslides-track" data-hslides-track>
        ${slidesHtml}
        <div class="hslides-item hslides-cta">
          <p class="p hslides-cta__muted">Want to see more?</p>
          ${renderButton({ label: 'explore the showcase', href: '/showcase', icon: 'arrow-diagonal' })}
          <p class="p hslides-cta__muted">Need a site like these? <a class="underline" href="https://darkroom.engineering/contact" target="_blank" rel="noopener noreferrer">Work with darkroom</a></p>
        </div>
      </div>
    </div>
  </div>
</section>

<section class="home-zoom" data-home-zoom>
  <div class="home-zoom__sticky">
    <div class="home-zoom__inner">
      <h2 class="h2 home-zoom__line home-zoom__line--top">so we built <br /><span class="contrast">web scrolling</span></h2>
      <h2 class="h3 home-zoom__center">Enter <br />Lenis</h2>
      <h2 class="h2 home-zoom__line home-zoom__line--bottom">As it should be</h2>
    </div>
  </div>
</section>

<section class="home-light" data-theme="light" data-threshold-light>
  <div class="dr-layout-block home-light__intro" data-snap-intro>
    <p class="p-l">Lenis is a free, <a class="contrast semi-bold" href="https://github.com/darkroomengineering/lenis" target="_blank" rel="noopener noreferrer">open-source library</a> that turns native scroll into a silky, controllable experience in a single line of code. Go no-code with the <a class="contrast semi-bold" href="https://framer.link/cHWxQZf" target="_blank" rel="noopener noreferrer">Framer plugin</a>, and keep everything accessible and under 6kb. Made by <a class="contrast semi-bold" href="https://darkroom.engineering" target="_blank" rel="noopener noreferrer">darkroom.engineering</a>.</p>
    <p class="p home-light__cta">Using Lenis in your project? <a class="contrast semi-bold" href="/sponsor">Sponsor it</a> or <a class="contrast semi-bold" href="https://darkroom.engineering/contact" target="_blank" rel="noopener noreferrer">work with darkroom</a>.</p>
  </div>
  <div class="features-track" data-threshold-features data-feature-cards>
    <div class="features-sticky">
      <aside class="features-heading">
        <p class="h3 appear-title" data-appear-title>
          <span class="appear-title__line"><span class="appear-title__inner">Lenis brings</span></span>
          <span class="appear-title__line"><span class="appear-title__inner grey">the heat</span></span>
        </p>
      </aside>
      <div class="features-stack">${featureCardsHtml}</div>
    </div>
  </div>
</section>`

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: 'darkroom.engineering',
      url: 'https://darkroom.engineering',
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: 'Lenis',
      url: SITE_URL,
      publisher: { '@id': `${SITE_URL}/#organization` },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      '@id': `${SITE_URL}/#software`,
      name: 'Lenis',
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Web',
      url: SITE_URL,
      codeRepository: 'https://github.com/darkroomengineering/lenis',
      license: 'https://opensource.org/licenses/MIT',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      author: { '@id': `${SITE_URL}/#organization` },
    },
  ]

  const html = renderDocument({
    title: 'Lenis – Smooth Scroll',
    description:
      'Lenis is a lightweight, open-source smooth scroll library built by darkroom.engineering.',
    path: '/',
    cssHref: opts.cssHref,
    jsHref: opts.jsHref,
    theme: 'dark',
    overlayHeader: true,
    webgl: 'arm',
    bodyHtml,
    jsonLd,
  })

  const markdown = `# Lenis – Smooth Scroll

The smooth scroll library by [darkroom.engineering](https://darkroom.engineering).

## Why smooth scroll?

- **Create more immersive interfaces**: Pull users into the flow of the experience.
- **One feel, every input**: Wheel, trackpad, or touch with consistent inertia across devices.
- **Make your animations flawless**: Keep WebGL and DOM in sync frame for frame.
- **Ship it in a single line**: \`new Lenis()\` — no CSS transforms, no hijacked scrollbars, no accessibility trade-offs.

## Features

1. One line setup — \`new Lenis()\`
2. No-code with the Framer plugin
3. Scroll snapping with \`lenis/snap\`
4. Attach Lenis to any element
5. Scroll horizontally and vertically
6. Infinite scrolling
7. Lightweight (under 1kb core)

## Links

- [Documentation](https://github.com/darkroomengineering/lenis/blob/main/README.md)
- [Showcase](/showcase)
- [Templates](/templates)
- [Sponsor](/sponsor)
- [Playground](/playground)
`

  return { html, markdown }
}

import {
  escapeHtml,
  iconSvg,
  linkAttrs,
  optimizeImageUrl,
  renderButton,
  renderDocument,
  renderNewsletter,
  renderShowcaseCard,
  safeJsonForScript,
  SITE_URL,
} from '../lib/html'
import {
  formatMetricCount,
  type GitHubSponsor,
  type MajorSponsor,
  mulberry32,
  type ShowcaseEntry,
  stackSponsors,
  TEMPLATE_FEATURE,
  toShowcaseCard,
} from '../lib/showcase'

export function renderTemplatesPage(opts: {
  entries: ShowcaseEntry[]
  cssHref: string
  jsHref: string
}): { html: string; markdown: string } {
  const seed = Math.floor(Date.now() / 86_400_000)
  const raw = opts.entries
    .filter((r) => r.sponsorTemplates || r.features.includes(TEMPLATE_FEATURE))
    .map((r) => ({
      ...toShowcaseCard(r),
      sponsored: Boolean(r.sponsorTemplates),
    }))

  const rand = mulberry32(seed)
  const keys = new Map(raw.map((c) => [c, rand()]))
  raw.sort((a, b) => (keys.get(a) ?? 0) - (keys.get(b) ?? 0))

  const regular = raw.filter((c) => !c.sponsored)
  const sponsors = raw.filter((c) => c.sponsored)

  const catCounts: Record<string, number> = {}
  for (const c of regular) {
    for (const cat of c.categories) catCounts[cat] = (catCounts[cat] ?? 0) + 1
  }
  for (const s of sponsors) {
    for (const cat of s.sponsorCategories) {
      catCounts[cat] = (catCounts[cat] ?? 0) + 1
    }
  }
  const categories = Object.keys(catCounts).sort(
    (a, b) => (catCounts[b] ?? 0) - (catCounts[a] ?? 0)
  )

  const visible = [...regular]
  stackSponsors(visible, Math.min(3, visible.length), sponsors)

  const cardsHtml =
    visible.length === 0
      ? `<div class="showcase-empty"><p class="p">No templates yet — check back soon.</p>${renderButton({ label: 'Browse the showcase', href: '/showcase', icon: 'arrow-diagonal' })}</div>`
      : visible
          .map((c, i) =>
            renderShowcaseCard(c, {
              className: 'showcase-grid__item',
              priority: i < 2,
              previewPurchase: true,
            })
          )
          .join('')

  const bodyHtml = `
<section class="dr-layout-block page-hero">
  <div class="page-hero__titles">
    <h1 class="h1">Lenis Templates</h1>
    <h2 class="h4">hand-curated templates powered by Lenis.</h2>
  </div>
  <div class="dr-layout-grid page-hero__newsletter">
    <div class="page-hero__newsletter-col">
      ${renderNewsletter()}
      <p class="page-hero__caption" style="margin-top:12px">Get the best scroll experiences delivered to your inbox weekly.</p>
    </div>
  </div>
</section>

<div class="dr-layout-grid filter-bar">
  <div class="filter-bar__search-wrap">
    <label class="sr-only" for="templates-search">Search templates</label>
    <input id="templates-search" class="filter-bar__search" type="text" placeholder="Search" autocomplete="off" />
    <span class="filter-bar__search-icon" id="templates-search-icon" aria-hidden="true">${iconSvg('magnifier')}</span>
    <button type="button" class="filter-bar__clear" id="templates-search-clear" aria-label="Clear search" hidden>${iconSvg('cross')}</button>
  </div>
  ${
    categories.length > 0
      ? `<div class="filter-bar__pills" id="templates-categories">
          <button type="button" class="filter-pill is-active" data-tpl-cat="">All</button>
          ${categories.map((cat) => `<button type="button" class="filter-pill" data-tpl-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`).join('')}
        </div>`
      : ''
  }
</div>

<section class="dr-layout-grid showcase-grid" id="templates-grid" aria-live="polite">
  ${cardsHtml}
</section>

<dialog id="template-preview-dialog" class="preview-dialog" aria-label="Template preview">
  <div class="preview-dialog__head">
    <p class="p" id="preview-title"></p>
    <div style="display:flex;align-items:center;gap:12px">
      ${renderButton({ label: 'Get template', href: '#', icon: 'arrow-diagonal', small: true, id: 'preview-buy-btn' })}
      <button type="button" id="preview-close-btn" class="filter-pill" aria-label="Close preview">✕</button>
    </div>
  </div>
  <iframe id="preview-iframe" class="preview-dialog__iframe" title="Template preview"></iframe>
</dialog>

<script type="application/json" id="templates-data">${safeJsonForScript({ regular, sponsors })}</script>`

  const html = renderDocument({
    title: 'Lenis Templates – Hand-curated templates powered by Lenis',
    description: 'Hand-curated templates powered by Lenis smooth scroll.',
    path: '/templates',
    cssHref: opts.cssHref,
    jsHref: opts.jsHref,
    theme: 'dark',
    webgl: 'particles',
    bodyHtml,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'Lenis Templates',
      url: `${SITE_URL}/templates`,
    },
  })

  const markdown = `# Lenis Templates

Hand-curated templates powered by Lenis (${raw.length} templates).

${visible.map((c) => `- [${c.title}](${c.href})`).join('\n')}
`

  return { html, markdown }
}

export function renderSponsorPage(opts: {
  githubStars: number | null
  npmDownloads: number | null
  majorSponsors: MajorSponsor[]
  githubSponsors: GitHubSponsor[]
  cssHref: string
  jsHref: string
}): { html: string; markdown: string } {
  const stats = [
    {
      value: opts.npmDownloads
        ? formatMetricCount(opts.npmDownloads)
        : '11.7M+',
      label: 'Monthly NPM Downloads',
    },
    {
      value: opts.githubStars ? formatMetricCount(opts.githubStars) : '17.8K+',
      label: 'GitHub Stars',
    },
    { value: '60K+', label: 'Monthly Impressions on X' },
    { value: '30K+', label: 'Monthly Website Visitors' },
    { value: '20K+', label: 'Monthly GitHub Visitors' },
    { value: '8K+', label: 'Monthly Showcase Visitors' },
  ]

  const supportItems = [
    {
      title: 'Operational costs',
      body: 'Covering the external services that keep Lenis and its ecosystem running.',
    },
    {
      title: 'Feeding the showcase',
      body: 'Curating and growing the gallery of sites built with Lenis.',
    },
    {
      title: 'Fixing issues',
      body: 'Triaging bug reports and keeping the library stable across browsers.',
    },
    {
      title: 'New features',
      body: 'Developing and shipping new capabilities for the community.',
    },
  ]

  const bodyHtml = `
<section class="dr-layout-block page-hero">
  <div class="page-hero__titles">
    <h1 class="h2">Become a Sponsor</h1>
    <p class="p" style="color:var(--theme-secondary-50)">Align your brand with the scroll engine <br class="desktop-only" />behind the web's most awarded websites.</p>
  </div>
  <div class="dr-layout-grid sponsor-ctas">
    ${renderButton({
      label: 'Sponsor Lenis',
      href: 'https://github.com/sponsors/darkroomengineering',
      icon: 'github',
      className: 'sponsor-ctas__btn sponsor-ctas__btn--gh',
    })}
    ${renderButton({
      label: 'One-time Donation',
      href: 'https://buy.polar.sh/polar_cl_mpaOpp6UGpjARFe8NX3SGczPGciijvpTpyiWN0PhAjK',
      icon: 'sponsor',
      className: 'sponsor-ctas__btn sponsor-ctas__btn--polar',
    })}
  </div>
</section>

${
  opts.majorSponsors.length > 0 || opts.githubSponsors.length > 0
    ? `<section class="dr-layout-grid" style="position:relative;z-index:1;padding-bottom:calc(80 * var(--vw));row-gap:calc(40 * var(--vw))">
        <h2 class="h4" style="grid-column:1/-1;text-align:center">Our Sponsors</h2>
        ${
          opts.majorSponsors.length > 0
            ? `<div style="grid-column:1/-1;display:flex;flex-wrap:wrap;justify-content:center;gap:var(--gap)">
                ${opts.majorSponsors
                  .map(
                    (s) =>
                      `<a ${linkAttrs(s.url)} style="height:calc(80 * var(--vw))"><img src="${escapeHtml(optimizeImageUrl(s.badge, 384))}" alt="${escapeHtml(s.title)}" loading="lazy" decoding="async" style="height:100%;width:auto;object-fit:contain" /></a>`
                  )
                  .join('')}
              </div>`
            : ''
        }
        ${
          opts.githubSponsors.length > 0
            ? `<div style="grid-column:1/-1;display:flex;flex-wrap:wrap;justify-content:center;gap:var(--gap)">
                ${opts.githubSponsors
                  .map(
                    (s) =>
                      `<a ${linkAttrs(s.url)} title="${escapeHtml(s.name ?? s.login)}" style="width:48px;height:48px;border-radius:50%;overflow:hidden;border:2px solid var(--color-secondary)"><img src="${escapeHtml(optimizeImageUrl(s.avatarUrl, 384))}" alt="${escapeHtml(s.name ?? s.login)}" width="48" height="48" loading="lazy" decoding="async" style="width:100%;height:100%;object-fit:cover" /></a>`
                  )
                  .join('')}
              </div>`
            : ''
        }
      </section>`
    : ''
}

<section class="dr-layout-grid" style="position:relative;z-index:1;padding-bottom:calc(80 * var(--vw))">
  <dl class="sponsor-stats">
    ${stats
      .map(
        (m) =>
          `<div class="sponsor-stat"><dt class="h4">${escapeHtml(m.value)}</dt><dd class="p-xs" style="opacity:.5">${escapeHtml(m.label)}</dd></div>`
      )
      .join('')}
  </dl>
</section>

<section class="dr-layout-grid" style="position:relative;z-index:1;padding-bottom:calc(80 * var(--vw));row-gap:calc(40 * var(--vw))">
  <h2 class="h4" style="grid-column:1/-1;text-align:center">Where Your Support Goes</h2>
  <div class="sponsor-cards">
    ${supportItems
      .map(
        (item) =>
          `<div class="sponsor-card"><span class="p-s">${escapeHtml(item.title)}</span><span class="p-xs" style="opacity:.5;text-transform:none;font-weight:400">${escapeHtml(item.body)}</span></div>`
      )
      .join('')}
  </div>
</section>

<section id="contact" class="dr-layout-grid" style="position:relative;z-index:1;padding-bottom:calc(120 * var(--vw))">
  <div id="sponsor-success" class="form-card" style="text-align:center;align-items:center" hidden>
    <p class="p-s">Thanks for your interest! We'll be in touch soon.</p>
    ${renderButton({ label: 'Showcase', href: '/showcase', icon: 'arrow-diagonal' })}
  </div>

  <form id="sponsor-form" class="form-card" novalidate>
    <div class="form-field">
      <label class="form-label" for="sp-company">Company Name</label>
      <input id="sp-company" name="company" class="form-input" type="text" placeholder="Acme Inc." />
    </div>
    <div class="form-field">
      <label class="form-label" for="sp-name">Contact Name *</label>
      <input id="sp-name" name="name" class="form-input" type="text" placeholder="Jane Doe" required />
      <p class="form-error" data-err="name" hidden></p>
    </div>
    <div class="form-field">
      <label class="form-label" for="sp-email">Email *</label>
      <input id="sp-email" name="email" class="form-input" type="email" placeholder="jane@acme.com" required />
      <p class="form-error" data-err="email" hidden></p>
    </div>
    <div class="form-field">
      <label class="form-label" for="sp-type">Partnership Type *</label>
      <select id="sp-type" name="type" class="form-select" required>
        <option value="">Select type</option>
        <option value="Sponsorship">Sponsorship</option>
        <option value="Showcase Ads">Showcase Ads</option>
        <option value="Other / Custom">Other / Custom</option>
      </select>
      <p class="form-error" data-err="type" hidden></p>
    </div>
    <div class="form-field">
      <label class="form-label" for="sp-message">Message</label>
      <textarea id="sp-message" name="message" class="form-textarea" placeholder="Tell us about your sponsorship goals..."></textarea>
    </div>
    ${renderButton({ label: 'Submit', type: 'submit', icon: 'mail', id: 'sponsor-submit-btn' })}
    <p class="form-error" id="sponsor-global-err" hidden role="alert"></p>
  </form>
</section>`

  const html = renderDocument({
    title: 'Become a Sponsor – Lenis',
    description:
      "Align your brand with Lenis, the smooth scroll engine behind the web's most awarded websites.",
    path: '/sponsor',
    cssHref: opts.cssHref,
    jsHref: opts.jsHref,
    theme: 'dark',
    webgl: 'particles',
    bodyHtml,
  })

  const markdown = `# Become a Sponsor — Lenis

Align your brand with the scroll engine behind the web's most awarded websites.

- [GitHub Sponsors](https://github.com/sponsors/darkroomengineering)
- [One-time Donation (Polar)](https://buy.polar.sh/polar_cl_mpaOpp6UGpjARFe8NX3SGczPGciijvpTpyiWN0PhAjK)

## Reach

${stats.map((s) => `- **${s.value}** ${s.label}`).join('\n')}
`

  return { html, markdown }
}

export function renderPrivacyPage(opts: { cssHref: string; jsHref: string }): {
  html: string
  markdown: string
} {
  const sections: [string, string[]][] = [
    [
      'Who we are',
      [
        'Lenis is an open-source project by darkroom.engineering. For anything about your data, email clement@lenis.dev.',
      ],
    ],
    [
      'Newsletter',
      [
        "When you subscribe we store your email address, your subscription status and your country, which we work out from your IP address at signup. If we don't have it yet, we fill it in the first time you open a lenis.dev link from the newsletter, since those links carry your subscriber ID. We don't keep the IP address itself. Until then, our overall stats may estimate it from your email domain (like .fr), without storing that guess.",
        'We use this to send the weekly Lenis Showcase email and to see roughly where our readers are. Every email has an unsubscribe link. Unsubscribing stops the emails and clears your country. We keep your address marked as unsubscribed unless you ask us to delete it.',
      ],
    ],
    [
      'Showcase submissions',
      [
        'When you submit a website we store its URL, title, the credits you enter and your email. Accepted submissions are published on the showcase with their credits. We only use your email about your submission, or for the newsletter if you tick that box.',
      ],
    ],
    [
      'Sponsor inquiries',
      [
        'The sponsor form sends your name, email, company and message to our team so we can reply.',
      ],
    ],
    [
      'Analytics and cookies',
      [
        "We use privacy-friendly metrics without tracking cookies or cross-site tracking. We don't set any tracking cookies.",
      ],
    ],
    [
      'Why we can use it',
      [
        'We send the newsletter because you asked for it (your consent). Country stats, analytics and replying to submissions and inquiries rely on our legitimate interest in running and improving the site.',
      ],
    ],
    [
      'Who handles it',
      [
        'Vercel hosts the site, Resend delivers the newsletter, Slack receives sponsor inquiries, and subscribers and submissions are stored in Cloudflare D1/R2. Some of these providers are based in the United States.',
      ],
    ],
    [
      'Your rights',
      [
        "You can ask to see, correct or delete your data, or object to how we use it, by emailing clement@lenis.dev. If you're in the EU or UK you can also complain to your local data protection authority.",
      ],
    ],
    [
      'Changes',
      ["If this changes we'll update this page and the date at the top."],
    ],
  ]

  const renderPrivacyParagraph = (text: string) =>
    escapeHtml(text).replaceAll(
      'clement@lenis.dev',
      '<a class="link" href="mailto:clement@lenis.dev">clement@lenis.dev</a>'
    )

  const bodyHtml = `
<div class="dr-layout-grid" style="position:relative;z-index:1">
  <div style="grid-column:1/-1;min-height:50vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center">
    <h1 class="h2" style="margin-bottom:calc(16 * var(--vw))">Privacy</h1>
    <p class="p-xs" style="opacity:.5">Last updated October 6, 2026</p>
  </div>
  <div class="p privacy-body">
    ${sections
      .map(
        ([title, paras]) =>
          `<section class="privacy-section"><h2 class="h4">${escapeHtml(title)}</h2>${paras.map((p) => `<p>${renderPrivacyParagraph(p)}</p>`).join('')}</section>`
      )
      .join('')}
  </div>
</div>`

  const html = renderDocument({
    title: 'Lenis — Privacy',
    description:
      'What lenis.dev collects about you, why, and how to remove it.',
    path: '/privacy',
    cssHref: opts.cssHref,
    jsHref: opts.jsHref,
    theme: 'dark',
    webgl: 'particles',
    bodyHtml,
  })

  const markdown = `# Privacy Policy — Lenis

Last updated October 6, 2026.

${sections.map(([t, ps]) => `## ${t}\n\n${ps.join('\n\n')}`).join('\n\n')}
`

  return { html, markdown }
}

export function renderSubscribePage(opts: {
  cssHref: string
  jsHref: string
}): { html: string; markdown: string } {
  const bodyHtml = `
<section class="subscribe-center">
  <div class="dr-layout-grid" style="row-gap:calc(16 * var(--vw))">
    <h1 class="h1" style="grid-column:1/-1">Lenis Showcase</h1>
    <p class="h4" style="grid-column:1/-1;color:var(--theme-secondary-50);margin-bottom:calc(16 * var(--vw))">weekly curation of the best scroll experiences.</p>
    <div class="page-hero__newsletter-col" style="grid-column:1/-1;max-width:520px;width:100%;margin-inline:auto">
      ${renderNewsletter()}
    </div>
  </div>
</section>`

  return {
    html: renderDocument({
      title: 'Subscribe – Lenis Showcase',
      description: 'Weekly curation of the best scroll experiences.',
      path: '/subscribe',
      cssHref: opts.cssHref,
      jsHref: opts.jsHref,
      theme: 'dark',
      webgl: 'particles',
      bodyHtml,
    }),
    markdown:
      '# Subscribe to Lenis Showcase\n\nWeekly curation of the best scroll experiences.\n',
  }
}

export function renderUnsubscribePage(opts: {
  cssHref: string
  jsHref: string
}): string {
  const bodyHtml = `
<main class="unsubscribe-page">
  <div>
    <h1 style="font-size:24px;font-weight:600;margin-bottom:24px;letter-spacing:-0.02em">Lenis Showcase</h1>
    <p id="unsub-status" style="font-size:16px;color:#555">Processing your request…</p>
  </div>
</main>`

  return renderDocument({
    title: 'Unsubscribe – Lenis Showcase',
    description: 'Unsubscribe from the Lenis Showcase newsletter.',
    path: '/unsubscribe',
    cssHref: opts.cssHref,
    jsHref: opts.jsHref,
    theme: 'light',
    standalone: true,
    noindex: true,
    bodyHtml,
  })
}

export function renderNotFoundPage(opts: { cssHref: string; jsHref: string }): {
  html: string
  markdown: string
} {
  const bodyHtml = `
<section class="not-found-page">
  <h1 class="h1">404</h1>
  <h2 class="h4">Page Not Found</h2>
  <p class="p-s" style="opacity:.7">The page you are looking for does not exist.</p>
  ${renderButton({ label: 'Go Home', href: '/', arrow: true })}
</section>`

  const html = renderDocument({
    title: '404 – Page Not Found | Lenis',
    description: 'The requested page could not be found.',
    path: '/404',
    cssHref: opts.cssHref,
    jsHref: opts.jsHref,
    theme: 'dark',
    webgl: 'particles',
    noindex: true,
    bodyHtml,
  })

  const markdown = `# 404 — Page Not Found

The requested route does not exist.

- [Home](/)
- [Showcase](/showcase)
- [Templates](/templates)
- [Sponsor](/sponsor)
- [Playground](/playground)
- [LLMs index](/llms.txt)
- [Sitemap](/sitemap.xml)
`

  return { html, markdown }
}

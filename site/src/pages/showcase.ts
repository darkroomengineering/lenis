import { colorSimilarity, hueOf, SWATCHES } from '../lib/color'
import {
  escapeHtml,
  iconSvg,
  linkAttrs,
  optimizeImageUrl,
  renderButton,
  renderDocument,
  renderNewsletter,
  renderOptimizedImg,
  renderShowcaseCard,
  safeJsonForScript,
  SITE_URL,
} from '../lib/html'
import {
  buildFacetOptions,
  computeFacetCounts,
  emptySelection,
  FACET_LABELS,
  FACETS,
  type ShowcaseEntry,
  type SubmitOptions,
  stackSponsors,
  TEMPLATE_FEATURE,
  toShowcaseCard,
  toUtmHref,
} from '../lib/showcase'

export function renderShowcasePage(opts: {
  entries: ShowcaseEntry[]
  cssHref: string
  jsHref: string
}): { html: string; markdown: string } {
  const list = opts.entries
    .map(toShowcaseCard)
    .sort(
      (a, b) =>
        new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    )

  const sponsors = list.filter((i) => i.sponsored)
  const corpus = list.filter(
    (i) => !(i.sponsored || i.features.includes(TEMPLATE_FEATURE))
  )
  const sortedList = [...corpus]
  stackSponsors(sortedList, 4, sponsors)

  const options = buildFacetOptions(corpus)
  const counts = computeFacetCounts(corpus, emptySelection(), '')
  const sponsorTagKeys = {
    categories: 'sponsorCategories',
    technologies: 'sponsorTechnologies',
    features: 'sponsorFeatures',
  } as const
  for (const item of sponsors) {
    for (const facet of FACETS) {
      for (const value of item[sponsorTagKeys[facet]]) {
        counts[facet][value] = (counts[facet][value] ?? 0) + 1
      }
    }
  }

  const totalCount = list.filter(
    (i) => i.sponsored || !i.features.includes(TEMPLATE_FEATURE)
  ).length
  const templateCount = opts.entries.filter(
    (r) => r.sponsorTemplates || r.features.includes(TEMPLATE_FEATURE)
  ).length

  const initialCards = sortedList.slice(0, 17)
  const cardsHtml = initialCards
    .map((card, i) =>
      renderShowcaseCard(card, {
        className: 'showcase-grid__item',
        featured: i < 2,
        priority: i < 2,
        viewTransitionName: `card-${card.id}`,
      })
    )
    .join('')

  const facetControlsHtml = FACETS.map((facet) => {
    const label = FACET_LABELS[facet]
    return `
      <button type="button" class="filter-pill" popovertarget="popover-${facet}" data-facet-trigger="${facet}">
        <span>${label}</span>
        <span class="filter-pill__count" data-facet-badge="${facet}" hidden>0</span>
        <span aria-hidden="true">▾</span>
      </button>
      <div id="popover-${facet}" popover="auto" class="filter-popover" data-facet-popover="${facet}">
        <div class="filter-popover__search-wrap">
          <input type="text" class="filter-popover__search" placeholder="Search ${label.toLowerCase()}" data-facet-search="${facet}" aria-label="Search ${label.toLowerCase()}" />
        </div>
        <div class="filter-popover__list" data-facet-list="${facet}"></div>
        <div class="filter-popover__footer" data-facet-footer="${facet}" hidden>
          <button type="button" class="filter-popover__reset" data-facet-reset="${facet}">Reset ${label.toLowerCase()}</button>
        </div>
      </div>`
  }).join('')

  const swatchButtonsHtml = `
    <div class="color-swatch-row">
      ${SWATCHES.slice(0, 1)
        .map(
          (s) =>
            `<button type="button" class="color-swatch-btn" data-color-swatch="${s.name}" title="${s.label}" aria-label="${s.label}" aria-pressed="false" style="background:${s.background}"></button>`
        )
        .join('')}
      <span class="color-swatch-divider" aria-hidden="true"></span>
      ${SWATCHES.slice(1)
        .map(
          (s) =>
            `<button type="button" class="color-swatch-btn" data-color-swatch="${s.name}" title="${s.label}" aria-label="${s.label}" aria-pressed="false" style="background:${s.background}"></button>`
        )
        .join('')}
    </div>`

  const payload = {
    entries: list.filter(
      (i) => i.sponsored || !i.features.includes(TEMPLATE_FEATURE)
    ),
    options,
    totalCount,
  }

  const bodyHtml = `
<section class="dr-layout-block page-hero">
  <div class="page-hero__titles">
    <h1 class="h1">Lenis Showcase</h1>
    <h2 class="h4">explore the best scroll experiences.</h2>
  </div>
  <div class="dr-layout-grid page-hero__newsletter">
    <div class="page-hero__newsletter-col">
      ${renderNewsletter()}
      <p class="page-hero__caption" style="margin-top:12px">Get the best scroll experiences delivered to your inbox weekly.</p>
    </div>
  </div>
</section>

<div class="dr-layout-grid filter-bar" id="filters" data-showcase-filters>
  <div class="filter-bar__search-wrap">
    <label class="sr-only" for="showcase-search">Search showcase</label>
    <input id="showcase-search" class="filter-bar__search" type="text" placeholder="Search" autocomplete="off" />
    <span class="filter-bar__search-icon" id="showcase-search-icon" aria-hidden="true">${iconSvg('magnifier')}</span>
    <button type="button" class="filter-bar__clear" id="showcase-search-clear" aria-label="Clear search" hidden>${iconSvg('cross')}</button>
  </div>
  <div class="filter-bar__pills">
    <button type="button" class="filter-pill is-active" id="showcase-all-btn">
      <span>All</span>
      <span class="filter-pill__count">${totalCount}</span>
    </button>
    ${facetControlsHtml}
    <button type="button" class="filter-pill" popovertarget="popover-color" id="color-trigger">
      <span id="color-trigger-label">Color</span>
      <span aria-hidden="true">▾</span>
    </button>
    <div id="popover-color" popover="auto" class="filter-popover">${swatchButtonsHtml}</div>
    <a href="/templates" class="filter-pill">
      <span>Templates</span>
      <span class="filter-pill__count">${templateCount}</span>
    </a>
  </div>
</div>

<section class="dr-layout-grid showcase-grid showcase-grid--bento" id="showcase-grid" aria-live="polite">
  ${cardsHtml}
</section>

<div class="dr-layout-grid showcase-load-more" id="showcase-load-more-wrap"${sortedList.length <= 17 ? ' hidden' : ''}>
  ${renderButton({ label: 'Load more', id: 'showcase-load-more' })}
</div>

<script type="application/json" id="showcase-data">${safeJsonForScript(payload)}</script>`

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${SITE_URL}/showcase#page`,
    name: 'Lenis Showcase',
    description: 'Explore the best scroll experiences built with Lenis.',
    url: `${SITE_URL}/showcase`,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: totalCount,
      itemListElement: initialCards.slice(0, 10).map((c, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: c.title,
        url: c.slug ? `${SITE_URL}/showcase/${c.slug}` : c.href,
      })),
    },
  }

  const html = renderDocument({
    title: 'Lenis Showcase – Explore the best scroll experiences',
    description: 'Explore the best scroll experiences built with Lenis.',
    path: '/showcase',
    cssHref: opts.cssHref,
    jsHref: opts.jsHref,
    theme: 'dark',
    webgl: 'particles',
    bodyHtml,
    jsonLd,
  })

  const markdown = `# Lenis Showcase

Explore the best scroll experiences built with Lenis (${totalCount} sites).

${sortedList
  .slice(0, 30)
  .map(
    (c) =>
      `- [${c.title}](${c.slug ? `/showcase/${c.slug}` : c.href})${c.credits.length ? ` — ${c.credits.map((cr) => cr.name).join(', ')}` : ''}`
  )
  .join('\n')}

- [Submit your work](/showcase/submit)
- [Browse Templates](/templates)
`

  return { html, markdown }
}

export function renderShowcaseEntryPage(opts: {
  entry: ShowcaseEntry
  allEntries: ShowcaseEntry[]
  cssHref: string
  jsHref: string
}): { html: string; markdown: string } {
  const card = toShowcaseCard(opts.entry)
  const facetGroups = [
    { facet: 'categories', values: card.categories },
    { facet: 'technologies', values: card.technologies },
    { facet: 'features', values: card.features },
  ].filter((g) => g.values.length > 0)

  const tags = new Set([
    ...card.categories,
    ...card.technologies,
    ...card.features,
  ])
  const sponsor = opts.allEntries.find(
    (r) => r.sponsorShowcase && r.slug && r.id !== opts.entry.id
  )
  const suggestions = opts.allEntries
    .filter((r) => r.id !== opts.entry.id && r.slug && r.id !== sponsor?.id)
    .map((r) => ({
      card: toShowcaseCard(r),
      score:
        [...r.categories, ...r.technologies, ...r.features].filter((v) =>
          tags.has(v)
        ).length + colorSimilarity(card.palette, r.palette ?? []),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, sponsor ? 7 : 8)
    .map((x) => x.card)

  if (sponsor) suggestions.splice(3, 0, toShowcaseCard(sponsor))

  const creditsHtml = card.credits
    .map((c, i) => {
      const sep = i < card.credits.length - 1 ? ', ' : ''
      if (c.url) {
        return `<a ${linkAttrs(toUtmHref(c.url))} class="link">${escapeHtml(c.name)}</a>${sep}`
      }
      return `<span>${escapeHtml(c.name)}</span>${sep}`
    })
    .join('')

  let mediaHtml = ''
  if (card.thumbnailType === 'image' && card.thumbnail) {
    mediaHtml = renderOptimizedImg({
      src: card.thumbnail,
      alt: card.title,
      width: 1200,
      sizes: '(max-width: 799px) 94vw, 90vw',
      priority: true,
    })
  } else if (card.thumbnail) {
    mediaHtml = `<video src="${escapeHtml(card.thumbnail)}"${card.poster ? ` poster="${escapeHtml(optimizeImageUrl(card.poster, 1200))}"` : ''} autoplay muted loop playsinline controls></video>`
  }

  const paletteHtml =
    card.palette.length > 0
      ? `<ul class="entry-palette" aria-label="Color palette">
          ${card.palette
            .map((hex) => {
              const swatch = hueOf(hex) ?? 'black-white'
              const label =
                SWATCHES.find((s) => s.name === swatch)?.label ?? swatch
              return `<li>
                <a href="/showcase?color=${swatch}" class="entry-palette__swatch" style="background-color:${escapeHtml(hex)}" aria-label="More ${escapeHtml(label.toLowerCase())} sites" title="${escapeHtml(label)}"></a>
                <span class="entry-palette__hex">${escapeHtml(hex)}</span>
              </li>`
            })
            .join('')}
        </ul>`
      : ''

  const bodyHtml = `
<section class="dr-layout-block entry-header">
  <a ${linkAttrs(card.href)}><h1 class="h2">${escapeHtml(card.title)}</h1></a>
  ${card.credits.length > 0 ? `<div class="p" style="color:var(--theme-secondary-50)">${creditsHtml}</div>` : ''}
</section>

${
  facetGroups.length > 0
    ? `<section class="dr-layout-grid entry-facets">
        <div class="entry-facets__list">
          ${facetGroups
            .flatMap((g) =>
              g.values.map(
                (v) =>
                  `<a href="/showcase?${g.facet}=${encodeURIComponent(v.toLowerCase())}" class="filter-pill">${escapeHtml(v)}</a>`
              )
            )
            .join('')}
        </div>
      </section>`
    : ''
}

<section class="dr-layout-grid entry-media">
  <a ${linkAttrs(card.href)} class="entry-media__frame" aria-label="Visit ${escapeHtml(card.title)}">${mediaHtml}</a>
  ${paletteHtml}
</section>

${
  suggestions.length > 0
    ? `<section class="dr-layout-grid showcase-grid" style="min-height:auto">
        <h2 class="p-s" style="grid-column:1/-1;color:var(--theme-secondary-50)">More from the showcase</h2>
        ${suggestions.map((s) => renderShowcaseCard(s, { className: 'showcase-grid__item' })).join('')}
      </section>`
    : ''
}

<section class="dr-layout-grid" style="position:relative;z-index:1;margin-bottom:calc(80 * var(--vw))">
  <div class="page-hero__newsletter-col" style="grid-column:1/-1;max-width:520px;width:100%;margin-inline:auto">
    ${renderNewsletter()}
    <p class="page-hero__caption" style="margin-top:12px;text-align:center">Get the best scroll experiences delivered to your inbox weekly.</p>
  </div>
</section>`

  const description = `Discover how ${card.title} uses Lenis smooth scroll to create a beautiful web experience.${card.technologies.length > 0 ? ` Built with ${card.technologies.join(', ')}.` : ''}`
  const ogImage =
    card.thumbnailType === 'image' && card.thumbnail
      ? card.thumbnail
      : card.poster || undefined

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: `${card.title} – Lenis Showcase`,
    description,
    url: `${SITE_URL}/showcase/${card.slug}`,
    ...(ogImage ? { image: ogImage } : {}),
    isPartOf: { '@id': `${SITE_URL}/#website` },
  }

  const html = renderDocument({
    title: `${card.title} – Lenis Showcase`,
    description,
    path: `/showcase/${card.slug}`,
    cssHref: opts.cssHref,
    jsHref: opts.jsHref,
    theme: 'dark',
    webgl: 'particles',
    ogImage,
    bodyHtml,
    jsonLd,
  })

  const markdown = `# ${card.title}

- URL: ${card.href}
${card.credits.length ? `- Credits: ${card.credits.map((c) => c.name).join(', ')}\n` : ''}${card.categories.length ? `- Categories: ${card.categories.join(', ')}\n` : ''}${card.technologies.length ? `- Technologies: ${card.technologies.join(', ')}\n` : ''}${card.features.length ? `- Features: ${card.features.join(', ')}\n` : ''}${card.palette.length ? `- Palette: ${card.palette.join(', ')}\n` : ''}
[Back to Lenis Showcase](/showcase)
`

  return { html, markdown }
}

export function renderSubmitPage(opts: {
  options: SubmitOptions
  cssHref: string
  jsHref: string
}): { html: string; markdown: string } {
  const renderMulti = (id: string, label: string, values: string[]) => `
    <div class="form-field">
      <span class="form-label">${label}</span>
      <button type="button" class="multiselect-trigger" popovertarget="ms-${id}" data-ms-trigger="${id}">
        <span data-ms-chips="${id}" style="display:contents"></span>
        <span data-ms-placeholder="${id}" style="opacity:.5">Select ${label.toLowerCase()}</span>
        <span style="margin-left:auto" aria-hidden="true">▾</span>
      </button>
      <div id="ms-${id}" popover="auto" class="filter-popover" data-ms-popover="${id}">
        <div class="filter-popover__list">
          ${values
            .map(
              (v) =>
                `<button type="button" class="filter-popover__item" data-ms-option="${id}" data-value="${escapeHtml(v)}"><span class="filter-popover__box" aria-hidden="true"></span><span>${escapeHtml(v)}</span></button>`
            )
            .join('')}
        </div>
      </div>
    </div>`

  const bodyHtml = `
<section class="dr-layout-block page-hero">
  <div class="page-hero__titles">
    <h1 class="h2">Submit website</h1>
    <p class="h4" style="color:var(--theme-secondary-50)">share scroll experiences <br class="desktop-only" />with the community.</p>
  </div>
</section>

<div class="dr-layout-grid" style="margin-bottom:calc(120 * var(--vw))">
  <div id="submit-success" class="form-card" style="text-align:center;align-items:center" hidden>
    <p class="p-s">Thanks for your submission! We will review it shortly.</p>
    ${renderButton({ label: 'showcase', href: '/showcase', icon: 'arrow-diagonal' })}
  </div>

  <form id="submit-form" class="form-card" novalidate>
    <div class="form-field">
      <label class="form-label" for="sub-url">Website URL *</label>
      <input id="sub-url" name="url" class="form-input" type="url" placeholder="https://example.com" required />
      <p class="form-error" data-err="url" hidden></p>
    </div>

    <div class="form-field">
      <label class="form-label" for="sub-title">Website Title *</label>
      <input id="sub-title" name="title" class="form-input" type="text" placeholder="My Amazing Website" required />
      <p class="form-error" data-err="title" hidden></p>
    </div>

    <div class="form-field">
      <span class="form-label">Credits *</span>
      <p class="form-error" data-err="credits" hidden></p>
      <div id="credits-list" style="display:flex;flex-direction:column;gap:12px"></div>
      <button type="button" id="add-credit-btn" class="form-label" style="height:40px;border:1px dashed color-mix(in oklab,var(--theme-contrast) 50%,transparent);border-radius:12px;text-transform:uppercase">+ Add credit</button>
    </div>

    ${renderMulti('features', 'Features', opts.options.features)}
    ${renderMulti('technologies', 'Technologies', opts.options.technologies)}
    ${renderMulti('categories', 'Categories', opts.options.categories)}

    <div class="form-field">
      <label class="form-label" for="sub-email">Email *</label>
      <input id="sub-email" name="email" class="form-input" type="email" placeholder="your@email.com" required />
      <p class="form-error" data-err="email" hidden></p>
    </div>

    <label style="display:flex;align-items:center;gap:12px">
      <input type="checkbox" id="sub-newsletter" name="subscribe" style="width:20px;height:20px;accent-color:var(--theme-contrast)" />
      <span class="form-label">Subscribe to the Lenis newsletter.<br />Get the best scroll experiences delivered to your inbox weekly.</span>
    </label>

    ${renderButton({ label: 'Submit', type: 'submit', icon: 'mail', id: 'submit-btn' })}
    <p class="form-error" id="submit-global-err" hidden role="alert"></p>
  </form>
</div>`

  const html = renderDocument({
    title: 'Submit website – Lenis Showcase',
    description:
      'Share scroll experiences built with Lenis with the community.',
    path: '/showcase/submit',
    cssHref: opts.cssHref,
    jsHref: opts.jsHref,
    theme: 'dark',
    webgl: 'particles',
    bodyHtml,
  })

  const markdown = `# Submit a Website to the Lenis Showcase

Share scroll experiences built with Lenis with the community at https://lenis.dev/showcase/submit.
`

  return { html, markdown }
}

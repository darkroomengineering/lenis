import { SWATCHES, type Swatch, swatchRank } from '../lib/color'
import { escapeHtml, iconSvg, linkAttrs, renderOptimizedImg } from '../lib/html'
import {
  computeFacetCounts,
  emptySelection,
  FACETS,
  type Facet,
  matchesFacet,
  matchesSearch,
  type Selection,
  type ShowcaseCardData,
  stackSponsors,
  toUtmHref,
} from '../lib/showcase'
import { initShell, observeLazyVideos } from './shell'

interface ShowcasePayload {
  entries: ShowcaseCardData[]
  options: Selection
  totalCount: number
}

function positionPopover(trigger: HTMLElement, popover: HTMLElement): void {
  const rect = trigger.getBoundingClientRect()
  popover.style.position = 'fixed'
  popover.style.top = `${Math.round(rect.bottom + 8)}px`
  const maxLeft = window.innerWidth - Math.max(popover.offsetWidth, 240) - 16
  popover.style.left = `${Math.max(16, Math.min(Math.round(rect.left), maxLeft))}px`
}

function renderCardHtml(
  card: ShowcaseCardData,
  featured: boolean,
  priority: boolean
): string {
  const imgSizes = featured
    ? '(max-width: 799px) 94vw, 48vw'
    : '(max-width: 799px) 94vw, 32vw'
  const imgWidth = featured ? 828 : 640

  let mediaHtml = ''
  if (card.thumbnailType === 'image' && card.thumbnail) {
    mediaHtml = renderOptimizedImg({
      src: card.thumbnail,
      alt: card.title,
      width: imgWidth,
      sizes: imgSizes,
      priority,
    })
  } else if (card.thumbnail) {
    const posterHtml = card.poster
      ? renderOptimizedImg({
          src: card.poster,
          alt: card.title,
          width: imgWidth,
          sizes: imgSizes,
          className: 'showcase-card__poster',
          priority,
        })
      : ''
    mediaHtml = `${posterHtml}<video data-lazy-video${priority ? ' data-priority="1"' : ''} data-src="${escapeHtml(card.thumbnail)}" muted loop playsinline preload="none"></video>`
  }

  const creditsHtml = card.credits
    .map((c, i) => {
      const sep = i < card.credits.length - 1 ? '<span>,&nbsp;</span>' : ''
      if (c.url) {
        return `<span><a ${linkAttrs(toUtmHref(c.url))}>${escapeHtml(c.name)}</a>${sep}</span>`
      }
      return `<span><span>${escapeHtml(c.name)}</span>${sep}</span>`
    })
    .join('')

  return `<article class="showcase-card showcase-grid__item${featured ? ' showcase-card--featured' : ''}" style="view-transition-name:card-${escapeHtml(card.id)}" data-card-id="${escapeHtml(card.id)}">
  <a ${linkAttrs(card.href)} class="showcase-card__media-link" aria-label="${escapeHtml(card.title)}">
    <div class="showcase-card__aspect">${mediaHtml}</div>
    ${card.sponsored ? '<span class="showcase-card__badge p-xs">Featured</span>' : ''}
    <span class="showcase-card__arrow" aria-hidden="true">${iconSvg('arrow-diagonal')}</span>
  </a>
  <div class="showcase-card__meta">
    <a ${linkAttrs(card.href)} class="showcase-card__title p">${escapeHtml(card.title)}</a>
    <div class="showcase-card__credits p-r">${creditsHtml}</div>
  </div>
</article>`
}

function bootShowcase(): void {
  const shell = initShell()
  const rawEl = document.getElementById('showcase-data')
  const gridEl = document.getElementById('showcase-grid')
  if (!rawEl || !gridEl) return

  const data = JSON.parse(rawEl.textContent || '{}') as ShowcasePayload
  const list = data.entries
  const sponsors = list.filter((i) => i.sponsored)
  const corpus = list.filter((i) => !i.sponsored)
  const sortedList = [...corpus]
  stackSponsors(sortedList, 4, sponsors)

  const params = new URLSearchParams(location.search)
  const selection: Selection = emptySelection()
  for (const facet of FACETS) {
    const raw = params.get(facet)?.split(',').filter(Boolean) ?? []
    selection[facet] = data.options[facet].filter((o) =>
      raw.includes(o.toLowerCase())
    )
  }
  const legacy = params.get('filters')?.split(',').filter(Boolean) ?? []
  for (const facet of FACETS) {
    for (const o of data.options[facet]) {
      if (legacy.includes(o.toLowerCase()) && !selection[facet].includes(o)) {
        selection[facet].push(o)
      }
    }
  }

  type SearchState =
    | { kind: 'idle'; query: string }
    | { kind: 'debouncing'; draft: string; committed: string; timerId: number }

  let searchState: SearchState = {
    kind: 'idle',
    query: params.get('search') ?? '',
  }
  const currentSearch = () =>
    searchState.kind === 'idle' ? searchState.query : searchState.committed

  let color: Swatch | null =
    SWATCHES.find((s) => s.name === params.get('color'))?.name ?? null
  let page = 0
  let stopVideos = observeLazyVideos(gridEl)

  const facetQueries: Record<Facet, string> = {
    categories: '',
    technologies: '',
    features: '',
  }

  const searchInput = document.getElementById(
    'showcase-search'
  ) as HTMLInputElement | null
  const searchIcon = document.getElementById('showcase-search-icon')
  const searchClear = document.getElementById('showcase-search-clear')
  const allBtn = document.getElementById('showcase-all-btn')
  const loadMoreWrap = document.getElementById('showcase-load-more-wrap')
  const loadMoreBtn = document.getElementById('showcase-load-more')
  const colorTrigger = document.getElementById('color-trigger')
  const colorTriggerLabel = document.getElementById('color-trigger-label')
  const colorPopover = document.getElementById('popover-color')

  if (searchInput && currentSearch()) searchInput.value = currentSearch()

  const syncUrl = () => {
    const next = new URLSearchParams()
    for (const facet of FACETS) {
      if (selection[facet].length > 0) {
        next.set(facet, selection[facet].map((v) => v.toLowerCase()).join(','))
      }
    }
    if (color) next.set('color', color)
    const activeSearch = currentSearch()
    if (activeSearch) next.set('search', activeSearch)
    const qs = next.toString()
    history.replaceState(
      {},
      '',
      qs ? `${location.pathname}?${qs}` : location.pathname
    )
  }

  const renderFacetPopovers = (
    counts: Record<Facet, Record<string, number>>
  ) => {
    for (const facet of FACETS) {
      const trigger = document.querySelector<HTMLElement>(
        `[data-facet-trigger="${facet}"]`
      )
      const badge = document.querySelector<HTMLElement>(
        `[data-facet-badge="${facet}"]`
      )
      const listEl = document.querySelector<HTMLElement>(
        `[data-facet-list="${facet}"]`
      )
      const footerEl = document.querySelector<HTMLElement>(
        `[data-facet-footer="${facet}"]`
      )
      const activeCount = selection[facet].length

      trigger?.classList.toggle('is-active', activeCount > 0)
      if (badge) {
        badge.hidden = activeCount === 0
        badge.textContent = String(activeCount)
      }
      if (footerEl) footerEl.hidden = activeCount === 0
      if (!listEl) continue

      const q = facetQueries[facet].toLowerCase()
      const opts = data.options[facet]
        .filter(
          (o) => (counts[facet][o] ?? 0) > 0 || selection[facet].includes(o)
        )
        .sort((a, b) => (counts[facet][b] ?? 0) - (counts[facet][a] ?? 0))
        .filter((o) => o.toLowerCase().includes(q))

      listEl.innerHTML =
        opts.length === 0
          ? '<span style="display:block;padding:8px;font-size:12px;opacity:.5">No options</span>'
          : opts
              .map((o) => {
                const checked = selection[facet].includes(o)
                return `<button type="button" class="filter-popover__item${checked ? ' is-checked' : ''}" data-toggle-facet="${facet}" data-option="${escapeHtml(o)}">
                  <span class="filter-popover__box" aria-hidden="true">${checked ? '✓' : ''}</span>
                  <span>${escapeHtml(o)}</span>
                  <span class="filter-popover__item-count">${counts[facet][o] ?? 0}</span>
                </button>`
              })
              .join('')
    }
  }

  const updateDom = () => {
    const matchesColor = (item: ShowcaseCardData) =>
      !color || swatchRank(item.palette, color) >= 0

    const activeSearch = currentSearch()
    const counts = computeFacetCounts(
      corpus.filter(matchesColor),
      selection,
      activeSearch
    )
    const sponsorKeys = {
      categories: 'sponsorCategories',
      technologies: 'sponsorTechnologies',
      features: 'sponsorFeatures',
    } as const
    for (const item of sponsors) {
      for (const facet of FACETS) {
        for (const v of item[sponsorKeys[facet]]) {
          counts[facet][v] = (counts[facet][v] ?? 0) + 1
        }
      }
    }

    renderFacetPopovers(counts)

    const selectedFlat = FACETS.flatMap((f) => selection[f])
    const hasSelection = color !== null || selectedFlat.length > 0
    allBtn?.classList.toggle('is-active', !hasSelection)

    if (colorTriggerLabel && colorTrigger) {
      const picked = SWATCHES.find((s) => s.name === color)
      colorTrigger.classList.toggle('is-active', Boolean(picked))
      colorTriggerLabel.innerHTML = picked
        ? `<span style="display:inline-block;width:14px;height:14px;border-radius:50%;border:1px solid #8c8c8c;vertical-align:middle;background:${picked.background}"></span>`
        : 'Color'
      for (const btn of document.querySelectorAll<HTMLButtonElement>(
        '[data-color-swatch]'
      )) {
        btn.setAttribute(
          'aria-pressed',
          String(btn.dataset.colorSwatch === color)
        )
      }
    }

    if (searchIcon && searchClear) {
      const hasSearch = (searchInput?.value ?? '') !== ''
      searchIcon.hidden = hasSearch
      searchClear.hidden = !hasSearch
    }

    const isFiltered = hasSelection || activeSearch !== ''
    const filteredList = sortedList.filter((item) => {
      if (isFiltered && item.sponsored) return false
      return (
        FACETS.every((f) => matchesFacet(item, f, selection[f])) &&
        matchesSearch(item, activeSearch) &&
        matchesColor(item)
      )
    })

    if (selectedFlat.length > 0) {
      const matchingSponsors = sponsors.filter((item) => {
        const tagSet = new Set([
          ...item.sponsorCategories,
          ...item.sponsorTechnologies,
          ...item.sponsorFeatures,
        ])
        return selectedFlat.some((f) => tagSet.has(f))
      })
      if (matchingSponsors.length > 0) {
        stackSponsors(
          filteredList,
          Math.min(3, filteredList.length),
          matchingSponsors
        )
      }
    }

    const isNarrowed = selectedFlat.length > 0 || color !== null
    const sliced = filteredList.slice(0, (isNarrowed ? 20 : 17) + page * 20)

    gridEl.classList.toggle('showcase-grid--bento', !isFiltered)
    stopVideos()

    if (sliced.length === 0) {
      gridEl.innerHTML = `<div class="showcase-empty"><p class="p">No results found</p><a href="/showcase/submit" class="dr-button cta"><span class="dr-button__icon">${iconSvg('arrow-diagonal')}</span><span class="dr-button__text"><span class="dr-button__label dr-button__label--primary">Submit your work</span><span class="dr-button__label dr-button__label--hover" aria-hidden="true">Submit your work</span></span></a></div>`
    } else {
      gridEl.innerHTML = sliced
        .map((c, idx) =>
          renderCardHtml(
            c,
            idx < 2 && !isNarrowed && activeSearch === '',
            idx < 2
          )
        )
        .join('')
    }

    stopVideos = observeLazyVideos(gridEl)
    if (loadMoreWrap) {
      loadMoreWrap.hidden = filteredList.length <= sliced.length
    }
    syncUrl()
    shell.lenis.resize()
  }

  const updateWithTransition = () => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => void
    }
    if (!reduced && typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(() => updateDom())
    } else {
      updateDom()
    }
  }

  // Position popovers on open
  for (const facet of FACETS) {
    const trigger = document.querySelector<HTMLElement>(
      `[data-facet-trigger="${facet}"]`
    )
    const popover = document.querySelector<HTMLElement>(
      `[data-facet-popover="${facet}"]`
    )
    popover?.addEventListener('toggle', (e) => {
      if ((e as ToggleEvent).newState === 'open' && trigger) {
        positionPopover(trigger, popover)
      }
    })
    const input = document.querySelector<HTMLInputElement>(
      `[data-facet-search="${facet}"]`
    )
    input?.addEventListener('input', () => {
      facetQueries[facet] = input.value
      updateDom()
    })
    const reset = document.querySelector<HTMLElement>(
      `[data-facet-reset="${facet}"]`
    )
    reset?.addEventListener('click', () => {
      selection[facet] = []
      page = 0
      updateWithTransition()
    })
    popover?.addEventListener('click', (e) => {
      const btn = (e.target as Element).closest<HTMLElement>(
        '[data-toggle-facet]'
      )
      if (!btn) return
      const opt = btn.dataset.option
      if (!opt) return
      const cur = selection[facet]
      selection[facet] = cur.includes(opt)
        ? cur.filter((v) => v !== opt)
        : [...cur, opt]
      page = 0
      updateWithTransition()
    })
  }

  colorPopover?.addEventListener('toggle', (e) => {
    if ((e as ToggleEvent).newState === 'open' && colorTrigger) {
      positionPopover(colorTrigger, colorPopover)
    }
  })

  colorPopover?.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLElement>(
      '[data-color-swatch]'
    )
    if (!btn) return
    const next = btn.dataset.colorSwatch as Swatch
    color = color === next ? null : next
    page = 0
    colorPopover.hidePopover()
    updateWithTransition()
  })

  allBtn?.addEventListener('click', () => {
    selection.categories = []
    selection.technologies = []
    selection.features = []
    color = null
    page = 0
    updateWithTransition()
  })

  const transitionSearch = (
    event:
      | { type: 'input'; value: string }
      | { type: 'commit' }
      | { type: 'clear' }
  ) => {
    if (event.type === 'input') {
      if (searchState.kind === 'debouncing') {
        window.clearTimeout(searchState.timerId)
      }
      if (searchIcon && searchClear) {
        searchIcon.hidden = event.value !== ''
        searchClear.hidden = event.value === ''
      }
      const committed = currentSearch()
      const timerId = window.setTimeout(
        () => transitionSearch({ type: 'commit' }),
        500
      )
      searchState = {
        kind: 'debouncing',
        draft: event.value,
        committed,
        timerId,
      }
      return
    }
    if (event.type === 'commit') {
      if (searchState.kind !== 'debouncing') return
      searchState = { kind: 'idle', query: searchState.draft.trim() }
      page = 0
      updateWithTransition()
      return
    }
    if (searchState.kind === 'debouncing') {
      window.clearTimeout(searchState.timerId)
    }
    if (searchInput) searchInput.value = ''
    searchState = { kind: 'idle', query: '' }
    page = 0
    updateWithTransition()
  }

  searchInput?.addEventListener('input', () => {
    transitionSearch({ type: 'input', value: searchInput.value })
  })

  searchClear?.addEventListener('click', () => {
    transitionSearch({ type: 'clear' })
  })

  loadMoreBtn?.addEventListener('click', () => {
    page++
    updateWithTransition()
  })

  // Populate filter popovers; only rewrite SSR grid when URL carries active filters
  const hasInitialFilters =
    FACETS.some((f) => selection[f].length > 0) ||
    currentSearch() !== '' ||
    color !== null
  if (hasInitialFilters) {
    updateDom()
  } else {
    const initialCounts = computeFacetCounts(corpus, selection, '')
    const sponsorKeys = {
      categories: 'sponsorCategories',
      technologies: 'sponsorTechnologies',
      features: 'sponsorFeatures',
    } as const
    for (const item of sponsors) {
      for (const facet of FACETS) {
        for (const v of item[sponsorKeys[facet]]) {
          initialCounts[facet][v] = (initialCounts[facet][v] ?? 0) + 1
        }
      }
    }
    renderFacetPopovers(initialCounts)
  }
}

bootShowcase()

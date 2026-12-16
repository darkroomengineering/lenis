import { escapeHtml, iconSvg, linkAttrs, renderOptimizedImg } from '../lib/html'
import {
  type ShowcaseCardData,
  stackSponsors,
  toUtmHref,
} from '../lib/showcase'
import { initShell, observeLazyVideos } from './shell'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function bootTemplates(): void {
  const shell = initShell()
  const dataEl = document.getElementById('templates-data')
  const gridEl = document.getElementById('templates-grid')
  const dialog = document.getElementById(
    'template-preview-dialog'
  ) as HTMLDialogElement | null
  if (!dataEl || !gridEl) return

  const { regular, sponsors } = JSON.parse(dataEl.textContent || '{}') as {
    regular: ShowcaseCardData[]
    sponsors: ShowcaseCardData[]
  }

  const selected = new Set<string>()
  let query = ''
  let stopVideos = observeLazyVideos(gridEl)

  const searchInput = document.getElementById(
    'templates-search'
  ) as HTMLInputElement | null
  const searchIcon = document.getElementById('templates-search-icon')
  const searchClear = document.getElementById('templates-search-clear')
  const catsEl = document.getElementById('templates-categories')

  const renderCard = (card: ShowcaseCardData, idx: number) => {
    let media = ''
    if (card.thumbnailType === 'image' && card.thumbnail) {
      media = renderOptimizedImg({
        src: card.thumbnail,
        alt: card.title,
        width: 640,
        sizes: '(max-width: 799px) 94vw, 32vw',
        priority: idx < 2,
      })
    } else if (card.thumbnail) {
      const poster = card.poster
        ? renderOptimizedImg({
            src: card.poster,
            alt: card.title,
            width: 640,
            sizes: '(max-width: 799px) 94vw, 32vw',
            className: 'showcase-card__poster',
            priority: idx < 2,
          })
        : ''
      media = `${poster}<video data-lazy-video${idx < 2 ? ' data-priority="1"' : ''} data-src="${escapeHtml(card.thumbnail)}" muted loop playsinline preload="none"></video>`
    }
    const previewAttrs = card.purchase
      ? ` data-preview-href="${escapeHtml(card.href)}" data-preview-purchase="${escapeHtml(card.purchase)}" data-preview-title="${escapeHtml(card.title)}"`
      : ''
    const credits = card.credits
      .map((c, i) => {
        const sep = i < card.credits.length - 1 ? '<span>,&nbsp;</span>' : ''
        return c.url
          ? `<span><a ${linkAttrs(toUtmHref(c.url))}>${escapeHtml(c.name)}</a>${sep}</span>`
          : `<span><span>${escapeHtml(c.name)}</span>${sep}</span>`
      })
      .join('')
    return `<article class="showcase-card showcase-grid__item">
      <a ${linkAttrs(card.href)} class="showcase-card__media-link" aria-label="${escapeHtml(card.title)}"${previewAttrs}>
        <div class="showcase-card__aspect">${media}</div>
        ${card.sponsored ? '<span class="showcase-card__badge p-xs">Featured</span>' : ''}
        <span class="showcase-card__arrow" aria-hidden="true">${iconSvg('arrow-diagonal')}</span>
      </a>
      <div class="showcase-card__meta">
        <a ${linkAttrs(card.href)} class="showcase-card__title p"${previewAttrs}>${escapeHtml(card.title)}</a>
        <div class="showcase-card__credits p-r">${credits}</div>
      </div>
    </article>`
  }

  const render = () => {
    const q = query.trim().toLowerCase()
    const isFiltered = selected.size > 0 || q !== ''
    const filtered = regular.filter((c) => {
      const catOk =
        selected.size === 0 || c.categories.some((cat) => selected.has(cat))
      const qOk =
        !q ||
        c.title.toLowerCase().includes(q) ||
        c.credits.some((cr) => cr.name.toLowerCase().includes(q))
      return catOk && qOk
    })

    let sponsorsToPlace: ShowcaseCardData[] = []
    if (!isFiltered) {
      sponsorsToPlace = sponsors
    } else if (selected.size > 0) {
      sponsorsToPlace = sponsors.filter((s) =>
        s.sponsorCategories.some((cat) => selected.has(cat))
      )
    }

    const visible = [...filtered]
    stackSponsors(visible, Math.min(3, visible.length), sponsorsToPlace)
    stopVideos()
    gridEl.innerHTML =
      visible.length === 0
        ? '<div class="showcase-empty"><p class="p">No templates match your filters.</p></div>'
        : visible.map(renderCard).join('')
    stopVideos = observeLazyVideos(gridEl)
    shell.lenis.resize()
  }

  catsEl?.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-tpl-cat]')
    if (!btn) return
    const cat = btn.dataset.tplCat ?? ''
    if (!cat) {
      selected.clear()
    } else if (selected.has(cat)) {
      selected.delete(cat)
    } else {
      selected.add(cat)
    }
    for (const el of catsEl.querySelectorAll<HTMLElement>('[data-tpl-cat]')) {
      const v = el.dataset.tplCat ?? ''
      el.classList.toggle(
        'is-active',
        v === '' ? selected.size === 0 : selected.has(v)
      )
    }
    render()
  })

  searchInput?.addEventListener('input', () => {
    query = searchInput.value
    if (searchIcon && searchClear) {
      searchIcon.hidden = query !== ''
      searchClear.hidden = query === ''
    }
    render()
  })

  searchClear?.addEventListener('click', () => {
    if (searchInput) searchInput.value = ''
    query = ''
    if (searchIcon && searchClear) {
      searchIcon.hidden = false
      searchClear.hidden = true
    }
    render()
  })

  // Native <dialog> iframe preview
  const titleEl = document.getElementById('preview-title')
  const buyEl = document.getElementById(
    'preview-buy-btn'
  ) as HTMLAnchorElement | null
  const iframeEl = document.getElementById(
    'preview-iframe'
  ) as HTMLIFrameElement | null
  const closeBtn = document.getElementById('preview-close-btn')

  const closeDialog = () => {
    dialog?.close()
    if (iframeEl) iframeEl.src = 'about:blank'
    shell.lenis.start()
  }

  gridEl.addEventListener('click', (e) => {
    const link = (e.target as Element).closest<HTMLElement>(
      '[data-preview-href]'
    )
    if (!link || !dialog) return
    e.preventDefault()
    if (titleEl) titleEl.textContent = link.dataset.previewTitle ?? ''
    if (buyEl) buyEl.href = link.dataset.previewPurchase ?? '#'
    if (iframeEl) iframeEl.src = link.dataset.previewHref ?? ''
    shell.lenis.stop()
    dialog.showModal()
  })

  closeBtn?.addEventListener('click', closeDialog)
  dialog?.addEventListener('close', () => {
    if (iframeEl) iframeEl.src = 'about:blank'
    shell.lenis.start()
  })
  dialog?.addEventListener('click', (e) => {
    if (e.target === dialog) closeDialog()
  })
}

function bootSubmit(): void {
  const shell = initShell()
  const form = document.getElementById('submit-form') as HTMLFormElement | null
  const successEl = document.getElementById('submit-success')
  const creditsList = document.getElementById('credits-list')
  const addCreditBtn = document.getElementById('add-credit-btn')
  if (!form || !creditsList) return

  interface Credit {
    name: string
    website: string
    twitter: string
    linkedin: string
    instagram: string
    email: string
  }

  const credits: Credit[] = [
    {
      name: '',
      website: '',
      twitter: '',
      linkedin: '',
      instagram: '',
      email: '',
    },
  ]
  const multi: Record<string, string[]> = {
    features: [],
    technologies: [],
    categories: [],
  }

  const renderCredits = () => {
    creditsList.innerHTML = credits
      .map(
        (c, i) => `
      <div class="credit-block" data-credit-idx="${i}">
        ${
          credits.length > 1
            ? `<div style="display:flex;justify-content:space-between;align-items:center"><span class="form-label">Credit ${i + 1}</span><button type="button" data-remove-credit="${i}" class="form-label" style="text-transform:uppercase">Remove</button></div>`
            : ''
        }
        <div class="credit-grid">
          <input class="form-input" data-cf="name" type="text" placeholder="Name *" value="${escapeHtml(c.name)}" aria-label="Credit ${i + 1} name" />
          <input class="form-input" data-cf="website" type="url" placeholder="Website URL" value="${escapeHtml(c.website)}" aria-label="Credit ${i + 1} website" />
          <input class="form-input" data-cf="twitter" type="text" placeholder="Twitter handle" value="${escapeHtml(c.twitter)}" aria-label="Credit ${i + 1} twitter" />
          <input class="form-input" data-cf="linkedin" type="url" placeholder="LinkedIn URL" value="${escapeHtml(c.linkedin)}" aria-label="Credit ${i + 1} linkedin" />
          <input class="form-input" data-cf="instagram" type="text" placeholder="Instagram handle" value="${escapeHtml(c.instagram)}" aria-label="Credit ${i + 1} instagram" />
          <input class="form-input" data-cf="email" type="email" placeholder="Email" value="${escapeHtml(c.email)}" aria-label="Credit ${i + 1} email" />
        </div>
      </div>`
      )
      .join('')
  }

  renderCredits()

  addCreditBtn?.addEventListener('click', () => {
    credits.push({
      name: '',
      website: '',
      twitter: '',
      linkedin: '',
      instagram: '',
      email: '',
    })
    renderCredits()
  })

  creditsList.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement
    const block = input.closest<HTMLElement>('[data-credit-idx]')
    const field = input.dataset.cf as keyof Credit | undefined
    if (!block || !field) return
    const idx = Number(block.dataset.creditIdx)
    if (credits[idx]) credits[idx][field] = input.value
  })

  creditsList.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLElement>(
      '[data-remove-credit]'
    )
    if (!btn || credits.length <= 1) return
    credits.splice(Number(btn.dataset.removeCredit), 1)
    renderCredits()
  })

  const renderMulti = (id: string) => {
    const chipsEl = document.querySelector<HTMLElement>(
      `[data-ms-chips="${id}"]`
    )
    const phEl = document.querySelector<HTMLElement>(
      `[data-ms-placeholder="${id}"]`
    )
    const vals = multi[id] ?? []
    if (phEl) phEl.hidden = vals.length > 0
    if (chipsEl) {
      chipsEl.innerHTML = vals
        .map(
          (v) =>
            `<span class="multiselect-chip">${escapeHtml(v)}<button type="button" data-ms-remove="${id}" data-value="${escapeHtml(v)}" aria-label="Remove ${escapeHtml(v)}">×</button></span>`
        )
        .join('')
    }
    for (const item of document.querySelectorAll<HTMLElement>(
      `[data-ms-option="${id}"]`
    )) {
      const active = vals.includes(item.dataset.value ?? '')
      item.classList.toggle('is-checked', active)
      const box = item.querySelector('.filter-popover__box')
      if (box) box.textContent = active ? '✓' : ''
    }
  }

  for (const id of ['features', 'technologies', 'categories']) {
    const trigger = document.querySelector<HTMLElement>(
      `[data-ms-trigger="${id}"]`
    )
    const pop = document.querySelector<HTMLElement>(`[data-ms-popover="${id}"]`)
    pop?.addEventListener('toggle', (e) => {
      if ((e as ToggleEvent).newState === 'open' && trigger) {
        const rect = trigger.getBoundingClientRect()
        pop.style.position = 'fixed'
        pop.style.top = `${Math.round(rect.bottom + 8)}px`
        pop.style.left = `${Math.round(rect.left)}px`
        pop.style.width = `${Math.round(rect.width)}px`
      }
    })
    pop?.addEventListener('click', (e) => {
      const btn = (e.target as Element).closest<HTMLElement>('[data-ms-option]')
      const val = btn?.dataset.value
      if (!val) return
      const cur = multi[id] ?? []
      multi[id] = cur.includes(val)
        ? cur.filter((x) => x !== val)
        : [...cur, val]
      renderMulti(id)
    })
    trigger?.addEventListener('click', (e) => {
      const rem = (e.target as Element).closest<HTMLElement>('[data-ms-remove]')
      if (!rem) return
      e.preventDefault()
      e.stopPropagation()
      const val = rem.dataset.value ?? ''
      multi[id] = (multi[id] ?? []).filter((x) => x !== val)
      renderMulti(id)
    })
  }

  const setErr = (key: string, msg: string) => {
    const el = form.querySelector<HTMLElement>(`[data-err="${key}"]`)
    if (!el) return
    el.textContent = msg
    el.hidden = !msg
  }

  const getField = (fd: FormData, key: string) => {
    const val = fd.get(key)
    return typeof val === 'string' ? val.trim() : ''
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const fd = new FormData(form)
    const url = getField(fd, 'url')
    const title = getField(fd, 'title')
    const email = getField(fd, 'email')
    const subscribe = Boolean(fd.get('subscribe'))
    const validCredits = credits.filter((c) => c.name.trim())

    setErr('url', url ? '' : 'Website URL is required')
    setErr('title', title ? '' : 'Website title is required')
    let emailErr = ''
    if (!email) emailErr = 'Email is required'
    else if (!EMAIL_RE.test(email)) emailErr = 'Please enter a valid email'
    setErr('email', emailErr)
    setErr(
      'credits',
      validCredits.length > 0
        ? ''
        : 'At least one credit with a name is required'
    )

    if (!url || !title || !EMAIL_RE.test(email) || validCredits.length === 0)
      return

    const btn = document.getElementById(
      'submit-btn'
    ) as HTMLButtonElement | null
    const globalErr = document.getElementById('submit-global-err')
    if (btn) btn.disabled = true
    if (globalErr) globalErr.hidden = true

    try {
      const res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          title,
          credits: validCredits,
          features: multi.features,
          technologies: multi.technologies,
          categories: multi.categories,
          email,
          subscribe,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(data.error || 'Something went wrong')
      form.hidden = true
      if (successEl) successEl.hidden = false
      shell.lenis.scrollTo(0)
    } catch (err) {
      if (btn) btn.disabled = false
      if (globalErr) {
        globalErr.textContent =
          err instanceof Error ? err.message : 'Something went wrong'
        globalErr.hidden = false
      }
    }
  })
}

function bootSponsor(): void {
  const shell = initShell()
  const form = document.getElementById('sponsor-form') as HTMLFormElement | null
  const successEl = document.getElementById('sponsor-success')
  if (!form) return

  const setErr = (key: string, msg: string) => {
    const el = form.querySelector<HTMLElement>(`[data-err="${key}"]`)
    if (!el) return
    el.textContent = msg
    el.hidden = !msg
  }

  const getField = (fd: FormData, key: string) => {
    const val = fd.get(key)
    return typeof val === 'string' ? val.trim() : ''
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const fd = new FormData(form)
    const company = getField(fd, 'company')
    const name = getField(fd, 'name')
    const email = getField(fd, 'email')
    const type = getField(fd, 'type')
    const message = getField(fd, 'message')

    setErr('name', name ? '' : 'Contact name is required')
    let emailErr = ''
    if (!email) emailErr = 'Email is required'
    else if (!EMAIL_RE.test(email)) emailErr = 'Please enter a valid email'
    setErr('email', emailErr)
    setErr('type', type ? '' : 'Sponsorship type is required')
    if (!name || !EMAIL_RE.test(email) || !type) return

    const btn = document.getElementById(
      'sponsor-submit-btn'
    ) as HTMLButtonElement | null
    const globalErr = document.getElementById('sponsor-global-err')
    if (btn) btn.disabled = true
    if (globalErr) globalErr.hidden = true

    try {
      const res = await fetch('/api/sponsor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company, name, email, type, message }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(data.error || 'Something went wrong')
      form.hidden = true
      if (successEl) successEl.hidden = false
      shell.lenis.scrollTo(0)
    } catch (err) {
      if (btn) btn.disabled = false
      if (globalErr) {
        globalErr.textContent =
          err instanceof Error ? err.message : 'Something went wrong'
        globalErr.hidden = false
      }
    }
  })
}

async function bootUnsubscribe(): Promise<void> {
  const statusEl = document.getElementById('unsub-status')
  if (!statusEl) return
  const id = new URLSearchParams(location.search).get('id')
  if (!id) {
    statusEl.textContent = 'Invalid unsubscribe link.'
    return
  }
  try {
    const res = await fetch('/api/newsletter/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    statusEl.textContent = res.ok
      ? "You've been unsubscribed from the newsletter."
      : 'Invalid unsubscribe link.'
  } catch {
    statusEl.textContent = 'Invalid unsubscribe link.'
  }
}

if (document.getElementById('templates-data')) bootTemplates()
else if (document.getElementById('submit-form')) bootSubmit()
else if (document.getElementById('sponsor-form')) bootSponsor()
else if (document.getElementById('unsub-status')) void bootUnsubscribe()

import Lenis from '../../../packages/core/index'
import { addRaf } from './raf'
import {
  mountParticlesWebGL,
  type ParticlesController,
} from './webgl-particles'

export type WebGLController = ParticlesController
export type WebGLMounter = (
  canvas: HTMLCanvasElement,
  opts?: { arm?: boolean }
) => WebGLController

export interface ShellOptions {
  mountWebGL?: WebGLMounter
}

export interface ShellContext {
  lenis: Lenis
  webgl: WebGLController | null
  setTheme: (theme: 'dark' | 'light') => void
  onScroll: (cb: (lenis: Lenis) => void) => () => void
  destroy: () => void
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function initSubscriberCountryBeacon(): void {
  if (location.pathname === '/unsubscribe') return
  const url = new URL(location.href)
  const id = url.searchParams.get('id')
  if (!id || !/^[a-z0-9]{15}$/.test(id)) return
  try {
    navigator.sendBeacon(
      '/api/newsletter/country',
      new Blob([JSON.stringify({ id })], { type: 'application/json' })
    )
  } catch {
    // ignore beacon failure
  }
  url.searchParams.delete('id')
  history.replaceState(history.state, '', url.pathname + url.search + url.hash)
}

export function observeLazyVideos(root: ParentNode = document): () => void {
  const videos = Array.from(
    root.querySelectorAll<HTMLVideoElement>('video[data-lazy-video]')
  )
  if (videos.length === 0) return () => {}

  const activate = (video: HTMLVideoElement) => {
    const src = video.dataset.src
    if (!src || video.src) return
    video.preload = 'metadata'
    video.src = src
    const poster = video.parentElement?.querySelector('.showcase-card__poster')
    const onPlay = () => poster?.classList.add('is-hidden')
    video.addEventListener('playing', onPlay, { once: true })
    void video.play().catch(() => {})
  }

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const video = entry.target as HTMLVideoElement
        if (entry.isIntersecting) {
          activate(video)
          if (video.paused && video.src) void video.play().catch(() => {})
        } else if (!video.paused) {
          video.pause()
        }
      }
    },
    { rootMargin: '0px', threshold: 0.25 }
  )

  for (const video of videos) {
    io.observe(video)
  }
  return () => io.disconnect()
}

function initNewsletterForms(signal: AbortSignal): void {
  for (const form of document.querySelectorAll<HTMLFormElement>(
    '[data-newsletter-form]'
  )) {
    form.addEventListener(
      'submit',
      async (e) => {
        e.preventDefault()
        const input = form.querySelector<HTMLInputElement>(
          'input[type="email"]'
        )
        const submitBtn = form.querySelector<HTMLButtonElement>(
          'button[type="submit"]'
        )
        const errEl =
          form.parentElement?.querySelector<HTMLElement>(
            '[data-newsletter-error]'
          ) ?? null
        const email = (input?.value ?? '').trim()

        if (!EMAIL_RE.test(email)) {
          if (errEl) {
            errEl.textContent = 'Please enter a valid email'
            errEl.hidden = false
          }
          return
        }

        if (errEl) errEl.hidden = true
        if (input) input.disabled = true
        if (submitBtn) {
          submitBtn.disabled = true
          const span = submitBtn.querySelector('span')
          if (span) span.textContent = 'Sending...'
        }

        try {
          const res = await fetch('/api/newsletter', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email }),
          })
          const data = (await res.json().catch(() => ({}))) as {
            error?: string
          }
          if (!res.ok) throw new Error(data.error || 'Something went wrong')
          form.innerHTML =
            '<p class="newsletter-form__success p-s">Thanks for subscribing!</p>'
        } catch (err) {
          if (input) input.disabled = false
          if (submitBtn) {
            submitBtn.disabled = false
            const span = submitBtn.querySelector('span')
            if (span) span.textContent = 'Subscribe'
          }
          if (errEl) {
            errEl.textContent =
              err instanceof Error ? err.message : 'Something went wrong'
            errEl.hidden = false
          }
        }
      },
      { signal }
    )
  }
}

function initMobileMenu(lenis: Lenis, signal: AbortSignal): void {
  const toggle = document.getElementById('mobile-menu-toggle')
  const menu = document.getElementById('mobile-menu')
  if (!toggle || !menu) return

  let open = false
  const setOpen = (next: boolean) => {
    open = next
    toggle.setAttribute('aria-expanded', String(open))
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu')
    if (open) {
      menu.hidden = false
      requestAnimationFrame(() => menu.classList.add('is-open'))
      document.documentElement.classList.add('nav')
      lenis.stop()
    } else {
      menu.classList.remove('is-open')
      document.documentElement.classList.remove('nav')
      lenis.start()
      window.setTimeout(() => {
        if (!open) menu.hidden = true
      }, 300)
    }
  }

  toggle.addEventListener('click', () => setOpen(!open), { signal })
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && open) setOpen(false)
    },
    { signal }
  )
  menu.addEventListener(
    'click',
    (e) => {
      if ((e.target as Element).closest('a')) setOpen(false)
    },
    { signal }
  )
}

function initCustomCursor(signal: AbortSignal): () => void {
  const el = document.getElementById('custom-cursor')
  if (!el || !matchMedia('(hover: hover) and (pointer: fine)').matches) {
    return () => {}
  }

  let tx = -100
  let ty = -100
  let cx = -100
  let cy = -100
  let active = false
  let stopRaf: (() => void) | null = null

  const tick = (_time: number, dt: number) => {
    const k = 1 - Math.exp(-12 * Math.min(dt * 0.001, 0.05))
    cx += (tx - cx) * k
    cy += (ty - cy) * k
    el.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`
    if (Math.hypot(tx - cx, ty - cy) < 0.25 && stopRaf) {
      stopRaf()
      stopRaf = null
    }
  }

  window.addEventListener(
    'pointermove',
    (e) => {
      tx = e.clientX
      ty = e.clientY
      if (!active) {
        active = true
        cx = tx
        cy = ty
        el.classList.add('is-visible')
      }
      const isInteractive = Boolean(
        (e.target as Element | null)?.closest(
          'a,button,input,label,select,textarea,[data-cursor="pointer"]'
        )
      )
      el.classList.toggle('is-pointer', isInteractive)
      if (!stopRaf) stopRaf = addRaf(tick, 10)
    },
    { passive: true, signal }
  )

  document.addEventListener(
    'pointerleave',
    () => {
      el.classList.remove('is-visible')
    },
    { signal }
  )

  return () => stopRaf?.()
}

function initDebugToggle(signal: AbortSignal): () => void {
  let gridEl: HTMLDivElement | null = null
  let fpsEl: HTMLDivElement | null = null
  let stopFps: (() => void) | null = null

  const toggleDebug = () => {
    if (gridEl) {
      gridEl.remove()
      fpsEl?.remove()
      stopFps?.()
      gridEl = null
      fpsEl = null
      stopFps = null
      return
    }
    gridEl = document.createElement('div')
    gridEl.className = 'debug-grid'
    for (let i = 0; i < 12; i++)
      gridEl.appendChild(document.createElement('span'))
    document.body.appendChild(gridEl)

    fpsEl = document.createElement('div')
    fpsEl.className = 'debug-fps'
    fpsEl.textContent = '-- fps'
    document.body.appendChild(fpsEl)

    let frames = 0
    let acc = 0
    stopFps = addRaf((_t, dt) => {
      frames++
      acc += dt * 0.001
      if (acc >= 0.5 && fpsEl) {
        fpsEl.textContent = `${Math.round(frames / acc)} fps`
        frames = 0
        acc = 0
      }
    }, 50)
  }

  if (new URLSearchParams(location.search).get('debug') === 'true') {
    toggleDebug()
  }

  window.addEventListener(
    'keydown',
    (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        toggleDebug()
      }
    },
    { signal }
  )

  return () => {
    gridEl?.remove()
    fpsEl?.remove()
    stopFps?.()
  }
}

export function initShell(opts?: ShellOptions): ShellContext {
  initSubscriberCountryBeacon()

  const ac = new AbortController()
  const { signal } = ac

  const lenis = new Lenis({
    lerp: 0.125,
    smoothWheel: true,
    syncTouch: false,
    stopInertiaOnNavigate: true,
    autoRaf: false,
    anchors: true,
  })

  const stopLenisRaf = addRaf((time) => {
    lenis.raf(time)
  }, 0)

  const canvas = document.getElementById(
    'lenis-webgl'
  ) as HTMLCanvasElement | null
  const mounter = opts?.mountWebGL ?? mountParticlesWebGL
  const webgl = canvas
    ? mounter(canvas, { arm: canvas.dataset.webglMode === 'arm' })
    : null

  const progressEl = document.getElementById('scroll-progress')
  const updateProgress = (progress: number) => {
    if (!progressEl) return
    const p = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0
    progressEl.style.transform = `scaleX(${p})`
  }

  const unsubScroll = lenis.on('scroll', (instance) => {
    webgl?.setScroll(instance.scroll)
    updateProgress(instance.progress)
  })
  updateProgress(lenis.progress)

  const layoutEl = document.getElementById('site-layout')
  const footerEl = document.querySelector<HTMLElement>('.site-footer')
  let currentTheme: 'dark' | 'light' =
    layoutEl?.getAttribute('data-theme') === 'light' ? 'light' : 'dark'

  const setTheme = (theme: 'dark' | 'light') => {
    if (theme === currentTheme) return
    currentTheme = theme
    layoutEl?.setAttribute('data-theme', theme)
    footerEl?.setAttribute('data-theme', theme)
    document.body.setAttribute('data-theme', theme)
  }

  initMobileMenu(lenis, signal)
  initNewsletterForms(signal)
  const stopVideos = observeLazyVideos(document)
  const stopCursor = initCustomCursor(signal)
  const stopDebug = initDebugToggle(signal)

  return {
    lenis,
    webgl,
    setTheme,
    onScroll: (cb) => lenis.on('scroll', cb),
    destroy: () => {
      ac.abort()
      stopLenisRaf()
      unsubScroll()
      stopVideos()
      stopCursor()
      stopDebug()
      webgl?.destroy()
      lenis.destroy()
    },
  }
}

// Auto-boot on shared pages that only import shell.ts (privacy, subscribe, showcase entry)
if (document.currentScript === null && document.getElementById('site-layout')) {
  const mode = document.body.dataset.pageScript
  if (!mode) {
    initShell()
  }
}

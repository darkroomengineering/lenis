import Lenis from '../../../packages/core/index'
import type { GpuController } from './gpu-shared'
import { addRaf } from './raf'
import { mountParticlesGPU } from './webgpu-particles'

export type WebGLController = GpuController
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

type MenuState =
  | { kind: 'closed' }
  | { kind: 'opening'; rafId: number }
  | { kind: 'open' }
  | { kind: 'closing'; timerId: number }

function initMobileMenu(lenis: Lenis, signal: AbortSignal): void {
  const toggle = document.getElementById('mobile-menu-toggle')
  const menu = document.getElementById('mobile-menu')
  if (!toggle || !menu) return

  let state: MenuState = { kind: 'closed' }

  const cancelPending = () => {
    if (state.kind === 'opening') cancelAnimationFrame(state.rafId)
    else if (state.kind === 'closing') window.clearTimeout(state.timerId)
  }

  const transition = (action: 'open' | 'close' | 'raf' | 'closed-timer') => {
    if (action === 'open') {
      if (state.kind === 'opening' || state.kind === 'open') return
      cancelPending()
      toggle.setAttribute('aria-expanded', 'true')
      toggle.setAttribute('aria-label', 'Close menu')
      menu.hidden = false
      document.documentElement.classList.add('nav')
      lenis.stop()
      const rafId = requestAnimationFrame(() => transition('raf'))
      state = { kind: 'opening', rafId }
      return
    }
    if (action === 'raf') {
      if (state.kind !== 'opening') return
      menu.classList.add('is-open')
      state = { kind: 'open' }
      return
    }
    if (action === 'close') {
      if (state.kind === 'closed' || state.kind === 'closing') return
      cancelPending()
      toggle.setAttribute('aria-expanded', 'false')
      toggle.setAttribute('aria-label', 'Open menu')
      menu.classList.remove('is-open')
      document.documentElement.classList.remove('nav')
      lenis.start()
      const timerId = window.setTimeout(() => transition('closed-timer'), 300)
      state = { kind: 'closing', timerId }
      return
    }
    if (state.kind !== 'closing') return
    menu.hidden = true
    state = { kind: 'closed' }
  }

  const isExpanded = () => state.kind === 'opening' || state.kind === 'open'

  toggle.addEventListener(
    'click',
    () => transition(isExpanded() ? 'close' : 'open'),
    { signal }
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && isExpanded()) transition('close')
    },
    { signal }
  )
  menu.addEventListener(
    'click',
    (e) => {
      if ((e.target as Element).closest('a')) transition('close')
    },
    { signal }
  )
  signal.addEventListener('abort', cancelPending, { once: true })
}

type CursorState =
  | { kind: 'hidden' }
  | {
      kind: 'visible'
      tx: number
      ty: number
      cx: number
      cy: number
      stopRaf: (() => void) | null
    }

function initCustomCursor(signal: AbortSignal): () => void {
  const el = document.getElementById('custom-cursor')
  if (!el || !matchMedia('(hover: hover) and (pointer: fine)').matches) {
    return () => {}
  }

  let state: CursorState = { kind: 'hidden' }

  const tick = (_time: number, dt: number) => {
    if (state.kind !== 'visible') return
    const k = 1 - Math.exp(-12 * Math.min(dt * 0.001, 0.05))
    state.cx += (state.tx - state.cx) * k
    state.cy += (state.ty - state.cy) * k
    el.style.transform = `translate3d(${state.cx.toFixed(1)}px, ${state.cy.toFixed(1)}px, 0)`
    if (Math.hypot(state.tx - state.cx, state.ty - state.cy) < 0.25) {
      transition({ type: 'settled' })
    }
  }

  const transition = (
    event:
      | { type: 'move'; x: number; y: number; pointer: boolean }
      | { type: 'leave' }
      | { type: 'settled' }
  ) => {
    if (event.type === 'move') {
      if (state.kind === 'hidden') {
        el.classList.add('is-visible')
        el.style.transform = `translate3d(${event.x.toFixed(1)}px, ${event.y.toFixed(1)}px, 0)`
        state = {
          kind: 'visible',
          tx: event.x,
          ty: event.y,
          cx: event.x,
          cy: event.y,
          stopRaf: addRaf(tick, 10),
        }
      } else {
        state.tx = event.x
        state.ty = event.y
        if (!state.stopRaf) state.stopRaf = addRaf(tick, 10)
      }
      el.classList.toggle('is-pointer', event.pointer)
      return
    }
    if (event.type === 'leave') {
      if (state.kind === 'visible') {
        state.stopRaf?.()
        el.classList.remove('is-visible')
        state = { kind: 'hidden' }
      }
      return
    }
    if (state.kind === 'visible' && state.stopRaf) {
      state.stopRaf()
      state.stopRaf = null
    }
  }

  window.addEventListener(
    'pointermove',
    (e) => {
      const pointer = Boolean(
        (e.target as Element | null)?.closest(
          'a,button,input,label,select,textarea,[data-cursor="pointer"]'
        )
      )
      transition({ type: 'move', x: e.clientX, y: e.clientY, pointer })
    },
    { passive: true, signal }
  )

  document.addEventListener(
    'pointerleave',
    () => transition({ type: 'leave' }),
    {
      signal,
    }
  )

  return () => {
    if (state.kind === 'visible') {
      state.stopRaf?.()
      state = { kind: 'hidden' }
    }
  }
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
  const mounter = opts?.mountWebGL ?? mountParticlesGPU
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

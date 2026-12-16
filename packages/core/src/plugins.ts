import { Animate } from './animate'
import type { LenisCore, LenisPlugin } from './core'
import { resolveLinkClick } from './links'
import { modulo } from './maths'
import { hasNestedScroll } from './nested-scroll'
import { resolveScrollTarget } from './scroll-target'
import type { EasingFunction } from './types'

const LINE_HEIGHT = 100 / 6
const defaultEasing: EasingFunction = (t) => Math.min(1, 1.001 - 2 ** (-10 * t))

export interface CoreScrollToOptions {
  offset?: number
  immediate?: boolean
  duration?: number
  easing?: EasingFunction
  lerp?: number
  onComplete?: () => void
}

/**
 * Smoothly scroll a `createLenis()` instance to a number, keyword (`'top'`, `'bottom'`),
 * `#id`, CSS selector, or `Element`.
 */
export function scrollTo(
  core: LenisCore,
  target: number | string | Element,
  options: CoreScrollToOptions = {}
): void {
  const {
    offset = 0,
    immediate = false,
    duration,
    easing = defaultEasing,
    lerp,
    onComplete,
  } = options

  const hooks = core._
  const isWindow = hooks.el === window
  const rootEl = isWindow ? document.documentElement : (hooks.el as HTMLElement)
  const limit = hooks.l()

  const resolved = resolveScrollTarget(
    target,
    offset,
    limit,
    core.scroll,
    hooks.h,
    isWindow,
    rootEl
  )
  if (resolved === undefined) return

  const dest = hooks.c(resolved, limit)
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  hooks.f = null
  core.target = dest

  if (immediate || reduced) {
    hooks.u(dest)
    onComplete?.()
    return
  }

  if (duration || lerp) {
    const animate = new Animate()
    animate.fromTo(core.scroll, dest, {
      duration,
      easing: duration ? easing : undefined,
      lerp: duration ? undefined : lerp,
      onUpdate: (value, completed) => {
        hooks.u(value)
        if (completed) onComplete?.()
      },
    })
    hooks.f = (dt) => {
      animate.advance(dt)
      return !animate.isRunning
    }
  } else if (onComplete) {
    const animate = new Animate()
    animate.fromTo(core.scroll, dest, {
      lerp: 0.1,
      onUpdate: (value, completed) => {
        hooks.u(value)
        if (completed) onComplete()
      },
    })
    hooks.f = (dt) => {
      animate.advance(dt)
      return !animate.isRunning
    }
  }

  hooks.k()
}

/**
 * Skip wheel smoothing inside `[data-lenis-prevent]`, `[data-lenis-prevent-wheel]`,
 * or elements matching an optional custom predicate.
 */
export function prevent(
  predicate?: (node: HTMLElement) => boolean
): LenisPlugin {
  return (core) => {
    core._.w.push((event, delta) => {
      for (const node of event.composedPath()) {
        if (!(node instanceof HTMLElement)) continue
        if (
          node.hasAttribute('data-lenis-prevent') ||
          node.hasAttribute('data-lenis-prevent-wheel') ||
          predicate?.(node)
        ) {
          return false
        }
        if (node === core._.el) break
      }
      return delta
    })
  }
}

/**
 * Allow nested scrollable containers (`overflow: auto | scroll`) to scroll natively
 * instead of being hijacked by the root smoother.
 */
export function nestedScroll(): LenisPlugin {
  return (core) => {
    core._.w.push((event, delta) => {
      const { deltaX, deltaY } = event
      for (const node of event.composedPath()) {
        if (!(node instanceof HTMLElement)) continue
        if (node === core._.el || node === document.documentElement) break
        if (hasNestedScroll(node, deltaX, deltaY)) return false
      }
      return delta
    })
  }
}

/**
 * Intercept clicks on same-page `#hash` links and smoothly scroll to their target.
 */
export function anchors(options: CoreScrollToOptions = {}): LenisPlugin {
  return (core) => {
    document.addEventListener(
      'click',
      (event) => {
        if (event.defaultPrevented || event.button !== 0) return
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return
        }
        const hash = resolveLinkClick(event, true, false)
        if (typeof hash !== 'string') return
        event.preventDefault()
        scrollTo(core, hash, options)
      },
      { signal: core.signal }
    )
  }
}

/**
 * Enable infinite wrap-around scrolling.
 */
export function infinite(): LenisPlugin {
  return (core) => {
    core._.c = (value, limit) => (limit > 0 ? modulo(value, limit) : 0)
  }
}

/**
 * Attach `createLenis()` to a custom `HTMLElement` scroll container instead of `window`.
 */
export function container(
  wrapper: HTMLElement,
  content: HTMLElement = wrapper
): LenisPlugin {
  return (core) => {
    const hooks = core._
    hooks.el = wrapper
    hooks.r = () => (hooks.h ? wrapper.scrollLeft : wrapper.scrollTop)
    hooks.s = (v) => (hooks.h ? wrapper.scrollTo(v, 0) : wrapper.scrollTo(0, v))
    hooks.l = () =>
      Math.max(
        0,
        hooks.h
          ? content.scrollWidth - wrapper.clientWidth
          : content.scrollHeight - wrapper.clientHeight
      )
  }
}

/**
 * Switch `createLenis()` to horizontal scrolling (`scrollX` / `scrollLeft`).
 * Must be placed after `container()` when both are used.
 */
export function horizontal(
  options: { gestureBoth?: boolean } = {}
): LenisPlugin {
  const { gestureBoth = true } = options
  return (core) => {
    const hooks = core._
    hooks.h = true
    if (hooks.el === window) {
      hooks.r = () => window.scrollX
      hooks.s = (v) => window.scrollTo(v, 0)
      hooks.l = () =>
        Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
    }
    hooks.w.push((event, verticalDelta) => {
      const { deltaMode } = event
      let dx = event.deltaX
      if (deltaMode === 1) dx *= LINE_HEIGHT
      else if (deltaMode === 2) dx *= window.innerWidth
      if (!gestureBoth) return dx
      return Math.abs(dx) >= Math.abs(verticalDelta) ? dx : verticalDelta
    })
  }
}

const EPSILON = 0.05

export type LenisCoreScrollCallback = (scroll: number) => void

export type LenisWheelHook = (
  event: WheelEvent,
  delta: number
) => number | false

export type LenisPlugin = (core: LenisCore) => void

export interface LenisCoreOptions {
  /** Linear interpolation intensity (0..1). @default 0.1 */
  lerp?: number
  /** Wheel delta multiplier. @default 1 */
  wheelMultiplier?: number
  /** Run an internal requestAnimationFrame loop on demand. @default true */
  autoRaf?: boolean
  /** Scroll callback fired on every position change. */
  onScroll?: LenisCoreScrollCallback
  /** Composable opt-in plugins. */
  plugins?: readonly LenisPlugin[]
}

/** Internal hooks exposed on the instance for opt-in plugins (`lenis/plugins`). */
export interface LenisHooks {
  /** Scroll wrapper (`window` by default; overridden by `container()`). */
  el: Window | HTMLElement
  /** Wheel intercept/transform hooks. Return `false` to pass through natively. */
  w: LenisWheelHook[]
  /** Target clamp/wrap function (overridden by `infinite()`). */
  c: (value: number, limit: number) => number
  /** Read current scroll offset. */
  r: () => number
  /** Write scroll offset to the browser. */
  s: (value: number) => void
  /** Compute maximum scroll offset. */
  l: () => number
  /** Custom frame stepper (used by `scrollTo()` for timed easing). */
  f: ((dt: number) => boolean) | null
  /** Commit a new scroll position and notify listeners. */
  u: (value: number) => void
  /** Start the animation loop on demand. */
  k: () => void
  /** Current axis flag (`true` when `horizontal()` is active). */
  h: boolean
}

export interface LenisCore {
  scroll: number
  target: number
  readonly limit: number
  readonly signal: AbortSignal
  /** Plugin hooks (consumed by `lenis/plugins`). */
  readonly _: LenisHooks
  raf(time: number): void
  start(): void
  stop(): void
  destroy(): void
}

export function createLenis(options: LenisCoreOptions = {}): LenisCore {
  const {
    lerp = 0.1,
    wheelMultiplier = 1,
    autoRaf = true,
    onScroll,
    plugins,
  } = options

  const win = window
  const ac = new AbortController()
  const { signal } = ac
  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)')

  let stopped = false
  let rafId = 0
  // -1 when idle, 0 when freshly woken, >0 while stepping
  let last = -1

  const update = (next: number) => {
    core.scroll = next
    hooks.s(next)
    onScroll?.(next)
  }

  const raf = (time: number) => {
    rafId = 0
    if (last < 0 || stopped) return

    const dt = last ? Math.min((time - last) / 1000, 0.1) : 0.016
    last = time

    let done: boolean
    if (hooks.f) {
      done = hooks.f(dt)
      if (done) hooks.f = null
    } else {
      const next =
        core.scroll +
        (core.target - core.scroll) * (1 - Math.exp(-lerp * 60 * dt))
      done = Math.abs(core.target - next) < EPSILON
      update(done ? core.target : next)
    }

    if (done) {
      last = -1
    } else if (autoRaf) {
      rafId = requestAnimationFrame(raf)
    }
  }

  const wake = () => {
    if (last >= 0 || stopped) return
    last = 0
    if (autoRaf && !rafId) rafId = requestAnimationFrame(raf)
  }

  const hooks: LenisHooks = {
    el: win,
    w: [],
    c: (v, max) => Math.max(0, Math.min(v, max)),
    r: () => win.scrollY,
    s: (v) => win.scrollTo(0, v),
    l: () =>
      Math.max(0, document.documentElement.scrollHeight - win.innerHeight),
    f: null,
    u: update,
    k: wake,
    h: false,
  }

  const core: LenisCore = {
    scroll: 0,
    target: 0,
    signal,
    _: hooks,
    get limit() {
      return hooks.l()
    },
    raf,
    start() {
      stopped = false
    },
    stop() {
      stopped = true
      last = -1
      hooks.f = null
      cancelAnimationFrame(rafId)
      rafId = 0
    },
    destroy() {
      core.stop()
      ac.abort()
    },
  }

  if (plugins) {
    for (const plugin of plugins) plugin(core)
  }

  core.scroll = core.target = hooks.r()

  hooks.el.addEventListener(
    'wheel',
    (event) => {
      const e = event as WheelEvent
      if (e.ctrlKey || reduced.matches) return
      if (stopped) {
        e.preventDefault()
        return
      }

      for (const node of e.composedPath()) {
        if (
          node instanceof HTMLElement &&
          (node.hasAttribute('data-lenis-prevent') ||
            node.hasAttribute('data-lenis-prevent-wheel'))
        ) {
          return
        }
        if (node === hooks.el) break
      }

      // Read deltaMode before deltaY so Firefox reports lines instead of pixels (#131)
      const { deltaMode } = e
      let delta = e.deltaY
      if (deltaMode === 1) delta *= 100 / 6
      else if (deltaMode === 2) delta *= win.innerHeight

      for (const hook of hooks.w) {
        const next = hook(e, delta)
        if (next === false) return
        delta = next
      }

      if (!delta) return
      e.preventDefault()
      hooks.f = null
      core.target = hooks.c(core.target + delta * wheelMultiplier, hooks.l())
      wake()
    },
    { passive: false, signal }
  )

  hooks.el.addEventListener(
    'scroll',
    () => {
      if (last >= 0) return
      const y = hooks.r()
      if (y !== core.scroll) {
        core.scroll = core.target = y
        onScroll?.(y)
      }
    },
    { passive: true, signal }
  )

  return core
}

import { version } from '../../../package.json'
import { debounce } from '../../utils/debounce'
import { Emitter } from '../../utils/emitter'
import { Axis } from './axis'
import { GesturesHandler } from './gestures-handler'
import { getKeyDelta, usesKey } from './keyboard'
import { clamp } from './maths'
import { ScrollingBox } from './scrolling-box'
import type {
  EventCallback,
  GestureCallback,
  GestureData,
  LenisEvent,
  LenisOptions,
  Orientation,
  ScrollCallback,
  Scrolling,
  ScrollToOptions,
  UserData,
} from './types'
import { defined, isScrollableElement } from './utils'

// How it works:
// - GesturesHandler normalizes wheel/touch events into gestures
// - onGesture routes each gesture to its axes (x and/or y) and animates their
//   targetScroll (smooth context), or lets the scroll stay native
// - each frame, raf() advances the axes and flushes their positions to the
//   wrapper in a single scrollTo call
// - onNativeScroll re-syncs the axes when the browser scrolls on its own
//   (scrollbar drag, keyboard, non-smooth gestures)

type OptionalPick<T, F extends keyof T> = Omit<T, F> & Partial<Pick<T, F>>

const defaultEasing = (t: number) => Math.min(1, 1.001 - 2 ** (-10 * t))

// Every live instance keyed by its root element — the double-adoption guard
// for `nested.mode: 'smooth'` and the lookup behind `Lenis.get`.
const instancesRegistry = new WeakMap<Element, Lenis>()
// Elements vetoed by `nested.filter` — the filter runs once per element.
const nestedVetoed = new WeakSet<Element>()
export class Lenis {
  // ─── internal state ───

  private _isScrolling: Scrolling = false // true when scroll is animating
  /** The manual lock, held from `lock()` to `unlock()`. Instance-wide — both axes are locked together or neither is. @see {@link isLocked} */
  private _isLocked = false
  /** The lock of a `scrollTo({ lock: true })`, held until that scroll ends or is interrupted. Kept apart from the manual lock so that neither releases the other. */
  private _scrollToLocked = false
  /** The id of the latest `scrollTo`, which `userData` and the `scrollTo` lock belong to. */
  private _scrollToId = 0
  private _preventNextNativeScrollEvent = false
  /** True once a native scroll event arrived during the current `'native'` phase. A gesture alone starts that phase too, and may never scroll the page (at a limit, cancelled). */
  private _hasNativeScrolled = false
  /** Pending frame for a scrollend dispatch — one per frame at most. @see {@link scheduleScrollendEvent} */
  private _scrollendRafId: number | null = null
  private _rafId: number | null = null
  private _isDragging = false // true while a mouse drag is scrolling (drag option)
  private _isDraggingSelection = false // true while a touch is dragging an iOS selection handle
  private _pressedNode: WeakRef<Node> | null = null // the last element pressed, where keys scroll from when nothing has focus
  // Safari shipped `scrollend` late — where it's missing, Lenis synthesizes one
  // on the native path so consumers get the event everywhere.
  private readonly supportsScrollend = 'onscrollend' in window
  // `.matches` is read at scroll time so preference changes apply live, no listener needed
  private readonly reducedMotionMediaQuery = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  )
  // aborting removes every wrapper listener at once — see destroy
  private readonly abortController = new AbortController()

  // ─── public state ───

  /**
   * Whether or not the last gesture was a touch
   */
  isTouch?: boolean
  /**
   * Whether the last gesture was a wheel
   */
  isWheel?: boolean
  /**
   * Whether the last gesture was a mouse drag
   */
  isDrag?: boolean
  /**
   * The time in ms since the lenis instance was created
   */
  time = 0
  /**
   * User data carried by the in-flight `scrollTo` operation, forwarded through
   * scroll callbacks. Set once per call — a 2D `scrollTo({ x, y })` shares one
   * `userData` across both axes and keeps it readable until the whole
   * operation completes (not wiped when the first axis lands).
   *
   * @example
   * lenis.scrollTo(100, {
   *   userData: {
   *     foo: 'bar'
   *   }
   * })
   */
  userData: UserData = {}
  /**
   * The options passed to the lenis instance
   */
  options: OptionalPick<
    Required<LenisOptions>,
    'onGesture' | 'content' | 'dimensions'
  >

  // ─── subsystems ───

  // Instanciated here as it doesn't need information from the options
  private readonly emitter = new Emitter()
  // Instanciated in the constructor as they need information from the options
  readonly scrollingBox: ScrollingBox // not private — used by the Snap class
  /** The horizontal scroll axis */
  readonly x: Axis
  /** The vertical scroll axis */
  readonly y: Axis
  private readonly gesturesHandler: GesturesHandler
  private readonly isIOS: boolean
  /** Instances adopted via `nested.mode: 'smooth'`, driven by this instance's raf. */
  private readonly nestedInstances = new Set<Lenis>()
  private _nestedSweepFrame = 0 // frame counter gating the disconnect sweep
  /** The instance that created this one via `nested.mode: 'smooth'`. */
  private _adopter: Lenis | null = null

  // ─── lifecycle ───

  /**
   * The Lenis instance mounted on `element` — adopted via `nested.mode: 'smooth'` or
   * created manually — if any.
   */
  static get(element: Element): Lenis | undefined {
    return instancesRegistry.get(element)
  }

  constructor({
    wrapper = window,
    content,
    eventsTarget,
    wheel,
    touch,
    drag,
    keyboard,
    programmatic,
    infinite = false,
    orientation = 'vertical', // vertical, horizontal, both
    gestureOrientation = orientation === 'vertical' ? 'vertical' : 'both', // vertical, horizontal, both — has no effect when orientation is 'both'
    onGesture,
    overscroll = true,
    autoRaf = true,
    anchors = true,
    nested,
    dimensions,
    stopInertiaOnNavigate = true,
    respectReducedMotion = true,
  }: LenisOptions = {}) {
    // Set version (deprecated)
    window.lenisVersion = version

    if (!window.lenis) {
      window.lenis = {}
    }

    window.lenis.version = version

    if (orientation === 'horizontal') {
      window.lenis.horizontal = true
    }

    if (touch?.smooth === true) {
      window.lenis.touch = true
    }

    // Check if wrapper is <html>, fallback to window
    if (!wrapper || wrapper === document.documentElement) {
      wrapper = window
    }

    if (wrapper === window) {
      content = document.documentElement
    }

    eventsTarget ??= wrapper

    this.isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1)

    // Setup options
    this.options = {
      wrapper,
      content,
      eventsTarget,
      wheel: {
        smooth: true,
        lerp: 0.1,
        multiplier: 1,
        ...defined(wheel), // overwrite default values
      },
      touch: {
        smooth: false,
        lerp: 0.1,
        multiplier: 1,
        inertia: 2,
        ...defined(touch),
        ...(this.isIOS &&
          defined(
            touch?.ios ?? {
              inertia: 1.7,
              lerp: 0.05,
            }
          )), // overwrite default values if iOS
      },
      drag: {
        enabled: false,
        multiplier: 1,
        inertia: 1.7,
        lerp: 0.1,
        ...defined(drag), // overwrite default values
      },
      keyboard: {
        smooth: false,
        lerp: 0.1,
        ...defined(keyboard), // overwrite default values
      },
      programmatic: {
        lerp: 0.1,
        ...defined(programmatic), // overwrite default values
      },
      infinite,
      gestureOrientation,
      orientation,
      onGesture,
      overscroll,
      autoRaf,
      anchors,
      nested: {
        mode: 'native',
        ...defined(nested), // overwrite default values
      },
      dimensions,
      stopInertiaOnNavigate,
      respectReducedMotion,
    }

    // set default duration and easing if not provided
    if (
      this.options.wheel?.duration !== undefined ||
      this.options.wheel?.easing !== undefined
    ) {
      this.options.wheel.duration ??= 1
      this.options.wheel.easing ??= defaultEasing
    }

    // set default duration and easing if not provided
    if (
      this.options.touch?.duration !== undefined ||
      this.options.touch?.easing !== undefined
    ) {
      this.options.touch.duration ??= 1
      this.options.touch.easing ??= defaultEasing
    }

    // set default duration and easing if not provided
    if (
      this.options.drag?.duration !== undefined ||
      this.options.drag?.easing !== undefined
    ) {
      this.options.drag.duration ??= 1
      this.options.drag.easing ??= defaultEasing
    }

    // set default duration and easing if not provided
    if (
      this.options.keyboard?.duration !== undefined ||
      this.options.keyboard?.easing !== undefined
    ) {
      this.options.keyboard.duration ??= 1
      this.options.keyboard.easing ??= defaultEasing
    }

    this.scrollingBox = new ScrollingBox(
      this.rootElement,
      this.options.content,
      this.options.dimensions
    )

    this.x = new Axis('x', this)
    this.y = new Axis('y', this)

    // Reset an axis when its CSS overflow flips (halts an in-flight animation on
    // a now non-scrollable axis, re-syncs to the browser position otherwise)
    this.scrollingBox.on('overflow style changed', this.onOverflowStyleChange)

    instancesRegistry.set(this.rootElement, this)

    // Setup class name
    this.updateClassName()

    // Set the initial scroll value for all scroll information (both axes,
    // history slot included — a page restored mid-scroll must boot with
    // zero velocity)
    this.x.reset()
    this.y.reset()

    // Add event listeners (all removed at once via abortController in destroy)
    const signal = this.abortController.signal

    this.options.wrapper.addEventListener('scroll', this.onNativeScroll, {
      signal,
    })

    this.options.wrapper.addEventListener(
      'scroll',
      this.debouncedNativeScrollReset,
      { signal }
    )

    // Always on `window`, even for element wrappers: `scrollend` doesn't bubble
    // from an element, and a listener on the target node can't stopPropagation
    // its siblings. The capture phase walks every ancestor either way, so this
    // is the only place the event can be stopped before user listeners see it.
    window.addEventListener('scrollend', this.onScrollEnd, {
      capture: true,
      signal,
    })

    if (this.options.anchors || this.options.stopInertiaOnNavigate) {
      this.options.wrapper.addEventListener(
        'click',
        this.onClick as EventListener,
        { signal }
      )
    }

    this.options.wrapper.addEventListener(
      'pointerdown',
      this.onPointerDown as EventListener,
      { signal }
    )

    if (this.options.keyboard.smooth) {
      // On window whatever the wrapper: the key belongs to the element that
      // has focus, and its own handlers have to run first
      window.addEventListener('keydown', this.onKeyDown, { signal })
      window.addEventListener('keydown', this.onKeyDownCapture, {
        capture: true,
        signal,
      })
      window.addEventListener('pointerdown', this.onPress, {
        capture: true,
        signal,
      })
    }

    // Setup gestures handler
    this.gesturesHandler = new GesturesHandler(eventsTarget as HTMLElement, {
      drag: this.options.drag.enabled,
    })
    this.gesturesHandler.on('gesture', this.onGesture)
    // drag start/end drives the `lenis-dragging` class via updateClassName
    this.gesturesHandler.on(
      'dragging',
      this.onDraggingChange as unknown as GestureCallback
    )
  }

  /**
   * Destroy the lenis instance, remove all event listeners and clean up the class name
   */
  destroy() {
    // adopted instances live and die with their adopter
    for (const child of this.nestedInstances) {
      child.destroy()
    }
    this.nestedInstances.clear()
    if (instancesRegistry.get(this.rootElement) === this) {
      instancesRegistry.delete(this.rootElement)
    }

    this.emitter.destroy()
    this.abortController.abort()

    this.debouncedNativeScrollReset.cancel()

    if (this._scrollendRafId !== null) {
      cancelAnimationFrame(this._scrollendRafId)
      this._scrollendRafId = null
    }

    this.gesturesHandler.destroy()
    this.scrollingBox.destroy()
    this.x.destroy()
    this.y.destroy()

    this.cleanUpClassName()

    if (this._rafId) {
      cancelAnimationFrame(this._rafId)
    }
  }

  // ─── events ───

  /**
   * Add an event listener for the given event and callback
   *
   * @param event Event name
   * @param callback Callback function
   * @returns Unsubscribe function
   */
  on(event: 'scroll', callback: ScrollCallback): () => void
  on(event: 'gesture', callback: GestureCallback): () => void
  on(event: LenisEvent, callback: EventCallback) {
    return this.emitter.on(event, callback as (...args: unknown[]) => void)
  }

  /**
   * Remove an event listener for the given event and callback
   *
   * @param event Event name
   * @param callback Callback function
   */
  off(event: 'scroll', callback: ScrollCallback): void
  off(event: 'gesture', callback: GestureCallback): void
  off(event: LenisEvent, callback: EventCallback) {
    return this.emitter.off(event, callback as (...args: unknown[]) => void)
  }

  private emit() {
    this.emitter.emit('scroll', this)
  }

  // ─── public api ───

  /**
   * Scroll to a target value
   *
   * @param target Numeric target, scroll-keyword (`'top'`, `'bottom'`, …), CSS selector,
   *               `HTMLElement`, or `{ x?, y? }` to drive each axis independently.
   *               A bare number / element / selector targets the active axis (the vertical
   *               one in `orientation: 'both'` mode); pass `{ x, y }` to scroll both at once.
   * @param options The options for the scroll
   *
   * @example
   * lenis.scrollTo(100, { duration: 1 })
   * lenis.scrollTo('#section')
   * lenis.scrollTo({ x: 200, y: 800 })       // 2D, dispatches to both axes
   */
  scrollTo(
    target: number | string | HTMLElement,
    options?: ScrollToOptions
  ): Promise<boolean>
  scrollTo(
    target: { x?: number; y?: number },
    options?: ScrollToOptions
  ): Promise<boolean>
  scrollTo(
    _target: number | string | HTMLElement | { x?: number; y?: number },
    options: ScrollToOptions = {}
  ): Promise<boolean> {
    return this.dispatchScrollTo(
      this.resolveScrollTargets(_target, options),
      options
    )
  }

  /**
   * Lock gestures — the user gestures Lenis would smooth scroll (wheel, touch,
   * drag) are suppressed on both axes. Native scrolling (keyboard, scrollbar,
   * a native touch pan already under way) and programmatic `scrollTo` still
   * run. Not a replacement for v1 `stop()`:
   * to pause scrolling, toggle the wrapper's CSS `overflow` (see
   * {@link isScrollable}). Pair with {@link unlock}.
   */
  lock() {
    this.isLocked = true
  }

  /** Release the lock. */
  unlock() {
    this.isLocked = false
  }

  /**
   * Stop the current scroll animation where it is and sync Lenis to the page.
   * An interrupted `scrollTo` resolves `false`, and a manual {@link lock} stays.
   *
   * Call it before something else scrolls the page, like a client-side router
   * on navigation, so Lenis doesn't carry on toward its previous target.
   */
  reset() {
    this.internalReset()
    this.emit()
  }

  /**
   * RequestAnimationFrame for lenis
   *
   * @param time The time in ms from an external clock like `requestAnimationFrame` or Tempus
   */
  raf = (time: number) => {
    const lastTime = this.time || time
    const deltaTime = time - lastTime
    this.time = time

    const xActive = this.x.advance(deltaTime * 0.001)
    const yActive = this.y.advance(deltaTime * 0.001)

    // If either axis animated this frame, flush both axes' positions to the wrapper
    // in a single `scrollTo` call (instead of two per-axis writes).
    if (xActive || yActive) {
      this.flushScroll()
      // After the write, so a listener that reads the DOM (ScrollTrigger) gets
      // this frame's position. An axis that just completed has emitted already.
      if (this.isAnyAxisAnimating) this.emit()
    }

    // advance adopted nested instances on this clock (they never own a raf loop)
    if (this.nestedInstances.size > 0) {
      for (const child of this.nestedInstances) {
        child.time = lastTime
        child.raf(time)
      }

      // destroy instances whose element left the DOM (unmounted modals,
      // recycled list nodes) — gated to ~1/s, isConnected is cheap but not free
      if (++this._nestedSweepFrame >= 60) {
        this._nestedSweepFrame = 0
        this.sweepNestedInstances()
      }
    }

    if (this.options.autoRaf) {
      // the loop only runs while something animates, `scrollTo` starts it again
      this._rafId = this.isAnimating ? requestAnimationFrame(this.raf) : null
    }
  }

  /** Whether this instance or one it adopted has an animation running. */
  private get isAnimating(): boolean {
    if (this.isAnyAxisAnimating) return true
    for (const child of this.nestedInstances) {
      if (child.isAnimating) return true
    }
    return false
  }

  /** Start the `autoRaf` loop if it is idle. */
  private startRaf(): void {
    // an adopted instance runs on its adopter's loop
    if (this._adopter) return this._adopter.startRaf()
    if (!this.options.autoRaf || this._rafId !== null) return

    this._rafId = requestAnimationFrame((time) => {
      // count one 60Hz frame instead of the time spent idle, which would
      // make the animation jump
      this.time = time - 1000 / 60
      this.raf(time)
    })
  }

  /**
   * Force lenis to recalculate the dimensions
   */
  resize() {
    this.scrollingBox.resize()
    this.sweepNestedInstances()
    this.internalReset()
    this.emit()
  }

  // ─── getters ───

  /**
   * The root element on which lenis is instanced
   */
  get rootElement() {
    return (
      this.options.wrapper === window
        ? document.documentElement
        : this.options.wrapper
    ) as HTMLElement
  }

  /**
   * Whether or not the scroll is horizontal
   */
  get isHorizontal() {
    return this.options.orientation === 'horizontal'
  }

  /**
   * The active scroll axis — `x` when `orientation` is `horizontal`, otherwise `y`.
   * The single-axis scroll getters/setters on the instance delegate to it.
   */
  private get activeAxis() {
    return this.isHorizontal ? this.x : this.y
  }

  /**
   * The current (animated) scroll value for the active axis.
   * In 2D, read each axis directly via `lenis.x.scroll` / `lenis.y.scroll`.
   */
  get scroll() {
    return this.activeAxis.scroll
  }

  /**
   * The target scroll value (active axis — `y` in `'vertical'`/`'both'`, `x` in `'horizontal'`).
   * In 2D mode read each axis directly via `lenis.x.targetScroll` / `lenis.y.targetScroll`.
   */
  get targetScroll() {
    return this.activeAxis.targetScroll
  }
  set targetScroll(value: number) {
    this.activeAxis.rawTargetScroll = value
  }

  /**
   * The raw animated scroll value, unwrapped in infinite mode (active axis —
   * see {@link scroll} for the wrapped view).
   */
  get rawScroll() {
    return this.activeAxis.rawScroll
  }
  set rawScroll(value: number) {
    this.activeAxis.rawScroll = value
  }

  /**
   * The raw target scroll value, unwrapped in infinite mode (active axis —
   * see {@link targetScroll} for the wrapped view).
   */
  get rawTargetScroll() {
    return this.activeAxis.rawTargetScroll
  }
  set rawTargetScroll(value: number) {
    this.activeAxis.rawTargetScroll = value
  }

  /**
   * The scroll value the browser currently reports for the active axis.
   */
  get actualScroll() {
    return this.activeAxis.actualScroll
  }

  /**
   * The current velocity of the scroll (active axis — see {@link targetScroll}).
   * Derived per update from the raw scroll history. In 2D, each axis has its
   * own velocity — `lenis.x.velocity` / `lenis.y.velocity`.
   */
  get velocity() {
    return this.activeAxis.velocity
  }

  /**
   * The scroll direction on the active axis: `1` forward, `-1` backward, `0` idle.
   * Derived from actual motion (the velocity sign).
   * Per-axis: `lenis.x.direction` / `lenis.y.direction`.
   */
  get direction() {
    return this.activeAxis.direction
  }

  /**
   * The maximum scroll value for the active axis.
   */
  get maxScroll() {
    return this.activeAxis.maxScroll
  }

  /**
   * Scroll progress (0..1) of the active axis relative to its `maxScroll`.
   */
  get progress() {
    return this.activeAxis.progress
  }

  /**
   * Current scroll state: `'native'` while consuming a non-smooth native scroll,
   * `'smooth'` while a Lenis animation is driving any axis, `false` when idle.
   * In 2D, becomes `false` only once *no* axis is animating.
   */
  get isScrolling() {
    return this._isScrolling
  }

  private set isScrolling(value: Scrolling) {
    if (this._isScrolling !== value) {
      this._isScrolling = value
      // belongs to the 'native' phase that just ended
      if (value !== 'native') this._hasNativeScrolled = false
      this.updateClassName()
    }
  }

  /**
   * Whether Lenis is currently smooth-scrolling (a Lenis animation is driving a
   * scroll, on any axis) — i.e. {@link isScrolling} is `'smooth'`.
   */
  get isSmooth() {
    return this.isScrolling === 'smooth'
  }

  /**
   * Whether a mouse drag is currently scrolling (see the `drag` option).
   * Mirrored on the root element as the `lenis-dragging` class.
   */
  get isDragging() {
    return this._isDragging
  }

  private set isDragging(value: boolean) {
    if (this._isDragging !== value) {
      this._isDragging = value
      this.updateClassName()
    }
  }

  /**
   * Whether the user can scroll: `true` when at least one live axis is scrollable
   * per `dimensions.isScrollable` (a scroll container with overflowing content,
   * refreshed by `ScrollingBox` on resize and `overflow` transitions).
   */
  get isScrollable() {
    const orientation = this.options.orientation
    if (orientation === 'horizontal') return this.x.isScrollable
    if (orientation === 'both')
      return this.x.isScrollable || this.y.isScrollable
    return this.y.isScrollable
  }

  /**
   * Whether Lenis-handled gestures (wheel, touch, drag) are suppressed. Native
   * scrolling is unaffected; v1's `isStopped` is `!isScrollable`. Instance-wide and
   * all-or-nothing — both axes are locked together or neither is. Set via
   * {@link lock} / {@link unlock} or a `scrollTo({ lock: true })` (for the
   * lifetime of that scroll). Programmatic `scrollTo` runs regardless.
   */
  get isLocked() {
    return this._isLocked || this._scrollToLocked
  }

  set isLocked(value: boolean) {
    this._isLocked = value
    // unlocking also ends the lock of a scrollTo in flight
    if (!value) this._scrollToLocked = false
    this.updateClassName()
  }

  private set scrollToLocked(value: boolean) {
    if (value === this._scrollToLocked) return
    this._scrollToLocked = value
    this.updateClassName()
  }

  /**
   * Whether the user prefers reduced motion and lenis is honoring it (see `respectReducedMotion` option)
   */
  get prefersReducedMotion() {
    return (
      this.options.respectReducedMotion && this.reducedMotionMediaQuery.matches
    )
  }

  /**
   * The class name applied to the wrapper element
   */
  get className() {
    let className = 'lenis'
    if (this.isLocked) className += ' lenis-locked'
    if (this.isScrolling) className += ' lenis-scrolling'
    if (this.isScrolling === 'smooth') className += ' lenis-smooth'
    if (this.options.drag.enabled) className += ' lenis-draggable'
    if (this.isDragging) className += ' lenis-dragging'
    return className
  }

  /** Whether any axis currently has an animation running. */
  private get isAnyAxisAnimating() {
    return this.x.animate.isRunning || this.y.animate.isRunning
  }

  // ─── gesture pipeline ───

  private onPress = (event: PointerEvent) => {
    if (event.target instanceof Node) {
      this._pressedNode = new WeakRef(event.target)
    }
  }

  // Runs before every other listener of the key, to move `onKeyDown` behind
  // the ones the page has added to window since: a page that handles a key
  // there has to be able to `preventDefault()` it first
  private onKeyDownCapture = () => {
    window.removeEventListener('keydown', this.onKeyDown)
    window.addEventListener('keydown', this.onKeyDown, {
      signal: this.abortController.signal,
    })
  }

  // Turns the keys that scroll a page into gestures, so they go through the
  // same pipeline as the wheel: nested scrollers, `data-lenis-prevent`,
  // `lock()` and reduced motion all apply (`keyboard.smooth` option)
  private onKeyDown = (event: KeyboardEvent) => {
    // a handler of the page took the key, or it is a shortcut or text input
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey
    ) {
      return
    }

    let composedPath = event.composedPath()

    if (usesKey(composedPath[0], event.key)) return

    // With nothing focused, the browser scrolls from the last element pressed:
    // a click inside a scroller sends the keys to it
    const pressedNode = this._pressedNode?.deref()
    if (composedPath[0] === document.body && pressedNode?.isConnected) {
      composedPath = []
      for (
        let node: Node | null = pressedNode;
        node;
        node = node.parentNode ?? (node as ShadowRoot).host ?? null
      ) {
        composedPath.push(node)
      }
    }

    // the key scrolls another part of the page
    if (!composedPath.includes(this.rootElement)) return

    // nothing to smooth: the browser scrolls instantly
    if (this.prefersReducedMotion) return

    // Page Up/Down, Space, Home and End scroll the vertical axis, or the only
    // axis of a horizontal instance
    const isHorizontal = this.options.orientation === 'horizontal'
    const axis = isHorizontal ? this.x : this.y
    const delta = getKeyDelta(
      event,
      (isHorizontal ? this.scrollingBox.width : this.scrollingBox.height) ?? 0,
      axis.targetScroll, // wrapped to the lap the scroll is on when `infinite`
      axis.maxScroll
    )
    if (!delta) return

    this.onGesture({ ...delta, event, type: 'keyboard' }, composedPath)
  }

  private onGesture = (
    _data: GestureData,
    eventPath = _data.event.composedPath()
  ) => {
    // return = false -> stop execution
    // return modified data -> modify the data and continue execution
    const data = this.options.onGesture?.(_data, this) ?? _data

    if (data === false) return

    // Emitted once per gesture, once this instance has decided what to do with
    // it. `ignored: true` marks input it lets through untouched — aimed at a
    // nested scroller or `data-lenis-prevent` element, zoom, off-axis, a locked
    // or non-scrollable instance — so observers (lenis/snap) can skip it. A
    // copy: an adopted child's emit must not leak its flag into ours.
    const emitGesture = (ignored = false): void => {
      this.emitter.emit('gesture', { ...data, ignored })
    }

    let { deltaX, deltaY, event, type } = data

    this.isTouch = type === 'touch'
    this.isWheel = type === 'wheel'
    this.isDrag = type === 'drag'
    const isKeyboard = type === 'keyboard'

    // keep zoom feature
    if (event.ctrlKey) return emitGesture(true)
    // @ts-expect-error
    if (event.lenisStopPropagation) return emitGesture(true)

    // If the touch grabbed an iOS text-selection handle, let the OS adjust the
    // selection instead of scrolling. Latched on touchstart, held until touchend.
    if (this.isTouch && this.isIOS) {
      if (event.type === 'touchstart') {
        this._isDraggingSelection = this.isTouchOnSelectionHandle(
          event as TouchEvent
        )
      }
      if (this._isDraggingSelection) {
        if (event.type === 'touchend') this._isDraggingSelection = false
        return emitGesture(true)
      }
    }

    if (this.isTouch) {
      deltaX *= this.options.touch.multiplier!
      deltaY *= this.options.touch.multiplier!
    } else if (this.isWheel) {
      deltaX *= this.options.wheel.multiplier!
      deltaY *= this.options.wheel.multiplier!
    } else if (this.isDrag) {
      deltaX *= this.options.drag.multiplier!
      deltaY *= this.options.drag.multiplier!
    }

    const isClickOrTap = deltaX === 0 && deltaY === 0

    // touch: a tap stops the inertia; drag: grabbing the page stops the fling
    const isTapToStop =
      ((this.options.touch.smooth &&
        this.isTouch &&
        event.type === 'touchstart') ||
        (this.isDrag && event.type === 'pointerdown')) &&
      isClickOrTap &&
      this.isScrollable &&
      !this.isLocked

    // Taps and zero-delta releases are ours (a slow touch/drag ends with one,
    // and lenis/snap snaps on it) — not ignored, just nothing to scroll.
    if (isTapToStop) {
      emitGesture()
      this.internalReset()
      return
    }

    if (isClickOrTap) return emitGesture()

    // catch if scrolling on nested scroll elements. This must run before the
    // unknown-gesture bail-out below: an off-axis gesture (e.g. a horizontal
    // swipe on a vertical page) may be aimed at a nested scroller and has to
    // reach the adoption / native-chaining logic
    const composedPath = eventPath.slice(0, eventPath.indexOf(this.rootElement)) // remove parents elements

    const gestureOrientation =
      Math.abs(deltaX) >= Math.abs(deltaY) ? 'horizontal' : 'vertical'

    // An adopted single-axis instance only takes gestures along its own axis. A
    // trackpad rarely scrolls perfectly straight, the rest of the gesture is
    // for the page
    if (
      this._adopter &&
      this.options.orientation !== 'both' &&
      gestureOrientation !== this.options.orientation
    )
      return emitGesture(true)

    const isPrevented = (node: HTMLElement) =>
      node.hasAttribute('data-lenis-prevent') ||
      (gestureOrientation === 'vertical' &&
        node.hasAttribute('data-lenis-prevent-vertical')) ||
      (gestureOrientation === 'horizontal' &&
        node.hasAttribute('data-lenis-prevent-horizontal')) ||
      (this.isTouch && node.hasAttribute('data-lenis-prevent-touch')) ||
      (this.isWheel && node.hasAttribute('data-lenis-prevent-wheel')) ||
      (isKeyboard && node.hasAttribute('data-lenis-prevent-keyboard'))

    for (const node of composedPath) {
      if (!(node instanceof HTMLElement)) continue

      if (isPrevented(node)) return emitGesture(true)

      if (
        // a key always stays with the scroller it natively scrolls
        (this.options.nested.mode !== 'none' || isKeyboard) &&
        isScrollableElement(node, { deltaX, deltaY })
      ) {
        // `nested.mode: 'smooth'` — everything everywhere all at once: adopt the
        // scroller with its own Lenis instance and hand it the in-flight
        // gesture, so even the first tick is smooth. Drags never adopt: the
        // child's pointer tracking can only start on its own pointerdown,
        // and native mouse drag is a no-op anyway. Already-adopted scrollers
        // never reach this point mid-range (their instance flags the event
        // via lenisStopPropagation); at their edges falling through to
        // `return` chains to this instance like any native scroller.
        // Input this instance leaves native, or a prevented ancestor, keeps
        // the scroller native too.
        if (
          this.options.nested.mode === 'smooth' &&
          ((this.isWheel && this.options.wheel.smooth) ||
            (this.isTouch && this.options.touch.smooth)) &&
          !composedPath.some(
            (node) => node instanceof HTMLElement && isPrevented(node)
          ) &&
          this.isNestedAdoptable(node)
        ) {
          this.adoptNestedScroller(node, data)
        }
        return emitGesture(true)
      }
    }

    // most likely a touchpad gesture, this keep prev/next page navigation working
    const isUnknownGesture =
      (this.options.gestureOrientation === 'vertical' && deltaY === 0) ||
      (this.options.gestureOrientation === 'horizontal' && deltaX === 0)

    if (isUnknownGesture) return emitGesture(true)

    const isSmooth =
      (this.options.touch.smooth && this.isTouch) ||
      (this.options.wheel.smooth && this.isWheel) ||
      // drag gestures only arrive when enabled, and dragging is inherently smooth
      this.isDrag ||
      isKeyboard // keys only arrive with `keyboard.smooth`

    // A native touch pan that is already under way can't be stopped: its
    // touchmove events are not cancelable, and on iOS the page follows the
    // finger whatever is written to it. The lock yields to it instead of
    // animating against the finger (#315)
    const isNativePan =
      !isSmooth && event.type === 'touchmove' && !event.cancelable

    // Emit before the lock gate: an observer may lock in response (a lenis/snap
    // grab starts its own scrollTo) and the gate then swallows this very
    // gesture instead of applying it on top — which would cancel that scrollTo
    // and leave the lock held. The flag reflects the pre-emit decision.
    emitGesture(!this.isScrollable || (this.isLocked && !isNativePan))

    if (!this.isScrollable || (this.isLocked && !isNativePan)) {
      if (event.cancelable) {
        event.preventDefault() // this will stop forwarding the event to the parent, this is problematic
      }
      return
    }

    if (!isSmooth) {
      this.isScrolling = 'native'
      // halt any in-flight animation on every axis, not just the active one —
      // a 2D scrollTo can be animating x even in single-axis mode
      this.x.animate.stop()
      this.y.animate.stop()
      // a locked scrollTo is over when a native pan gets here: release its
      // lock, a manual `lock()` stays
      this.scrollToLocked = false
      // A gesture that doesn't scroll the page (at a limit, cancelled, blocked
      // by `touch-action`) brings no native scroll event, so nothing would end
      // the 'native' state. Start the settle window from the gesture itself;
      // scroll events that follow extend it as usual.
      this.debouncedNativeScrollReset()
      // @ts-expect-error
      event.lenisStopPropagation = true
      return
    }

    // Route the gesture to its axes: in 2D, deltaX drives x and deltaY drives y
    // (gestureOrientation has no effect); in single-axis mode gestureOrientation
    // picks which delta drives the active axis.
    let axes: { axis: Axis; delta: number }[]
    if (this.options.orientation === 'both') {
      axes = [
        { axis: this.x, delta: deltaX },
        { axis: this.y, delta: deltaY },
      ]
    } else {
      let delta = deltaY
      if (this.options.gestureOrientation === 'both') {
        delta = Math.abs(deltaY) > Math.abs(deltaX) ? deltaY : deltaX
      } else if (this.options.gestureOrientation === 'horizontal') {
        delta = deltaX
      }
      axes = [{ axis: this.activeAxis, delta }]
    }

    // Release inertia: on touchend/pointerup the raw delta is replaced by a
    // fling based on each driven axis's own velocity.
    const isRelease =
      event.type === 'touchend' ||
      event.type === 'pointerup' ||
      event.type === 'pointercancel'
    const pointerOptions = this.isDrag ? this.options.drag : this.options.touch
    if (isRelease) {
      const inertia = pointerOptions.inertia!
      for (const entry of axes) {
        entry.delta =
          Math.sign(entry.delta) * Math.abs(entry.axis.velocity) ** inertia
      }
    }

    // An axis "consumes" the gesture if it's scrollable AND mid-range or pushing
    // further into the boundary in the delta's direction.
    // Scroll values can be fractional while maxScroll derives from rounded values,
    // so the end check needs a 1px threshold instead of strict equality (and native
    // overscroll can push the value outside [0, maxScroll]).
    // https://developer.mozilla.org/en-US/docs/Web/API/Element/scrollHeight#determine_if_an_element_has_been_totally_scrolled
    const consuming = ({ axis, delta }: { axis: Axis; delta: number }) => {
      if (!axis.isScrollable) return false
      const atStart = axis.rawScroll <= 0
      const atEnd = axis.maxScroll - axis.rawScroll <= 1
      // consume if the axis can scroll further in the delta's direction
      if (delta > 0) return !atEnd
      if (delta < 0) return !atStart
      return !(atStart || atEnd)
    }

    if (
      !this.options.overscroll ||
      this.options.infinite ||
      (this.options.wrapper !== window && axes.some(consuming))
    ) {
      // @ts-expect-error
      event.lenisStopPropagation = true
    } else if (isKeyboard && this.options.wrapper !== window) {
      // Scrolled all the way, and not heading back: the key is for an ancestor
      // or the browser
      const isAtRestAtEdge = ({ axis, delta }: { axis: Axis; delta: number }) =>
        [axis.rawScroll, axis.rawTargetScroll].every((scroll) =>
          delta > 0 ? axis.maxScroll - scroll <= 1 : scroll <= 0
        )
      // a key moves one axis
      const driven = axes.find(({ delta }) => delta !== 0)

      if (driven && isAtRestAtEdge(driven)) {
        const style = getComputedStyle(this.rootElement)
        const overscrollBehavior =
          driven.axis === this.x
            ? style.overscrollBehaviorX
            : style.overscrollBehaviorY

        // Unless CSS contains this axis: some browsers chain a native keyboard
        // scroll despite containment
        if (!['contain', 'none'].includes(overscrollBehavior)) return
      }
    }

    if (event.cancelable) {
      event.preventDefault()
    }

    const pointerConfig = isRelease
      ? {
          lerp: pointerOptions.lerp,
          duration: pointerOptions.duration,
          easing: pointerOptions.easing,
        }
      : { lerp: 1 } // 1:1 finger/pointer tracking while the gesture is held
    const wheelConfig = {
      lerp: this.options.wheel.lerp,
      duration: this.options.wheel.duration,
      easing: this.options.wheel.easing,
    }
    const keyboardConfig = {
      lerp: this.options.keyboard.lerp,
      duration: this.options.keyboard.duration,
      easing: this.options.keyboard.easing,
    }
    let config: typeof wheelConfig | typeof pointerConfig = pointerConfig
    if (this.isWheel) config = wheelConfig
    else if (isKeyboard) config = keyboardConfig

    // Drive each axis independently. The isScrollable/isLocked gate above covers
    // the instance; in 2D a non-scrollable axis still has to be skipped here.
    for (const { axis, delta } of axes) {
      if (delta !== 0 && axis.isScrollable) {
        this.scrollAxisTo(axis, axis.rawTargetScroll + delta, {
          programmatic: false,
          ...config,
        })
      }
    }
  }

  /**
   * Destroy adopted instances whose element left the DOM. `destroy` cascades,
   * so grandchildren of an unmounted subtree go down with their adopter.
   */
  private sweepNestedInstances() {
    for (const child of this.nestedInstances) {
      if (!child.rootElement.isConnected) {
        this.nestedInstances.delete(child)
        child.destroy()
      }
    }
  }

  /** Whether a nested scroller is eligible for `nested.mode: 'smooth'` adoption. */
  private isNestedAdoptable(element: HTMLElement) {
    // one instance per element — covers manual instances too
    if (instancesRegistry.has(element)) return false
    if (nestedVetoed.has(element)) return false
    // native scroll UX on form fields / editable content is load-bearing
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      element instanceof HTMLSelectElement ||
      element.isContentEditable
    )
      return false

    const filter = this.options.nested.filter
    if (filter && filter(element) === false) {
      nestedVetoed.add(element)
      return false
    }

    return true
  }

  /**
   * `nested.mode: 'smooth'`: mount a Lenis instance on the scroller the user just
   * gestured on, inheriting this instance's config (including `nested` —
   * that's the recursion), and hand it the in-flight gesture so the very
   * first tick is already smooth. The child is driven by this instance's raf
   * and destroyed with it; from the next gesture on, the child's own
   * element-level listeners take over via `lenisStopPropagation`.
   */
  private adoptNestedScroller(element: HTMLElement, data: GestureData) {
    // orientation is detected from the element's scrollable axes, not inherited
    const style = getComputedStyle(element)
    const scrollableX =
      ['auto', 'overlay', 'scroll'].includes(style.overflowX) &&
      element.scrollWidth > element.clientWidth
    const scrollableY =
      ['auto', 'overlay', 'scroll'].includes(style.overflowY) &&
      element.scrollHeight > element.clientHeight

    let orientation: Orientation = 'vertical'
    if (scrollableX && scrollableY) orientation = 'both'
    else if (scrollableX) orientation = 'horizontal'

    // the constructor sets this global for horizontal instances; an adopted
    // carousel should not mark the page as horizontal
    const isPageHorizontal = window.lenis.horizontal

    const child = new Lenis({
      wrapper: element,
      eventsTarget: element,
      orientation,
      gestureOrientation: orientation,
      wheel: this.options.wheel,
      touch: this.options.touch,
      drag: this.options.drag,
      keyboard: this.options.keyboard,
      programmatic: this.options.programmatic,
      overscroll: this.options.overscroll,
      nested: this.options.nested,
      onGesture: this.options.onGesture,
      respectReducedMotion: this.options.respectReducedMotion,
      // page-level concerns stay on the instance the user created
      infinite: false,
      anchors: false,
      stopInertiaOnNavigate: false,
      // driven by this instance's raf — an own loop would outlive the element
      autoRaf: false,
    })

    window.lenis.horizontal = isPageHorizontal

    child._adopter = this
    this.nestedInstances.add(child)

    // Hand off the in-flight gesture. For touch, seed the child's tracking
    // with this instance's last touch position so the child's next touchmove
    // delta is continuous (the child never saw touchstart).
    if (data.type === 'touch') {
      child.gesturesHandler.touchStart.x = this.gesturesHandler.touchStart.x
      child.gesturesHandler.touchStart.y = this.gesturesHandler.touchStart.y
    }
    child.onGesture(data)
  }

  // iOS renders text-selection handles at the start and end points of the
  // selection. A touch starting within a handle-sized radius of either point is
  // the user grabbing a handle, not scrolling.
  private isTouchOnSelectionHandle(event: TouchEvent) {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0)
      return false

    const touch = event.targetTouches[0] ?? event.changedTouches[0]
    if (!touch) return false

    const rects = selection.getRangeAt(0).getClientRects()
    if (rects.length === 0) return false

    const first = rects[0]!
    const last = rects[rects.length - 1]!
    const HANDLE_RADIUS = 40 // px — handles are large, finger-sized touch targets

    const nearStart =
      Math.hypot(touch.clientX - first.left, touch.clientY - first.top) <=
      HANDLE_RADIUS
    const nearEnd =
      Math.hypot(touch.clientX - last.right, touch.clientY - last.bottom) <=
      HANDLE_RADIUS

    return nearStart || nearEnd
  }

  private onClick = (event: PointerEvent | MouseEvent) => {
    // the browser opens or downloads the link, this page stays where it is
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return

    const path = event.composedPath()

    // urls of the anchor elements in the path. An href the URL parser rejects
    // (`href="http://"`) is returned as written, and `new URL` throws on it
    const linkElementsUrls = path.flatMap((node) => {
      if (!(node instanceof HTMLAnchorElement && node.href)) return []
      // `_top` and `_parent` are this page too, unless it is in an iframe
      if (!/^(_self|_top|_parent)?$/i.test(node.target)) return []
      if (node.hasAttribute('download')) return []
      try {
        return [new URL(node.href)]
      } catch {
        return []
      }
    })

    const currentUrl = new URL(window.location.href)

    if (this.options.anchors) {
      // compared part by part: a page opened with a login in its URL has it in
      // `link.href` but not in `location.href`. Another query string is another
      // page, unless a client-side router took the click and stays in this one
      const anchorElementUrl = linkElementsUrls.find(
        (targetUrl) =>
          currentUrl.protocol === targetUrl.protocol &&
          currentUrl.host === targetUrl.host &&
          currentUrl.pathname === targetUrl.pathname &&
          (currentUrl.search === targetUrl.search || event.defaultPrevented) &&
          targetUrl.hash
      )

      if (anchorElementUrl) {
        const options =
          typeof this.options.anchors === 'object' && this.options.anchors
            ? this.options.anchors
            : undefined

        // same order as the browser: the id as written, then the hash
        // percent-decoded (e.g. `#footnote-%E2%80%A0` for `id="footnote-†"`),
        // where a `%` that starts no valid sequence stays as it is (`#100%`)
        const { hash } = anchorElementUrl
        const target = document.getElementById(hash.slice(1))
          ? hash
          : hash.replace(/(?:%[\da-f]{2})+/gi, (sequence) => {
              try {
                return decodeURIComponent(sequence)
              } catch {
                return sequence
              }
            })

        this.scrollTo(target, options)
        return
      }
    }

    if (this.options.stopInertiaOnNavigate) {
      const hasPageLinkElementUrl = linkElementsUrls.some(
        (targetUrl) =>
          currentUrl.host === targetUrl.host &&
          currentUrl.pathname !== targetUrl.pathname
      )

      if (hasPageLinkElementUrl) {
        this.internalReset()
        return
      }
    }
  }

  private onPointerDown = (event: PointerEvent | MouseEvent) => {
    if (event.button === 1) {
      this.internalReset()
    }
  }

  private onDraggingChange = (dragging: boolean) => {
    this.isDragging = dragging
  }

  private onNativeScroll = () => {
    if (this._preventNextNativeScrollEvent) {
      this._preventNextNativeScrollEvent = false
      return
    }

    if (this.isScrolling !== 'smooth') {
      // Sync each axis to the browser's reported scroll position. In single-axis
      // mode the inactive axis just re-reads 0 (or whatever the user dragged via a
      // visible scrollbar); in `'both'` mode both axes track native scroll.
      for (const axis of [this.x, this.y]) {
        // rotate the history slot, then write — velocity/direction derive
        axis.rawLastScroll = axis.rawScroll
        axis.rawScroll = axis.rawTargetScroll = axis.actualScroll
      }

      if (this.isScrollable) {
        this.isScrolling = 'native'
        this._hasNativeScrolled = true
      }

      this.emit()
    }
  }

  // Runs on every native scroll event, even ones onNativeScroll ignores, and
  // on every non-smoothed gesture, which may not scroll at all: nothing for
  // 400ms → settle the whole system. Re-check the state at fire time — a lerp
  // tail can move <1px/frame and stop producing native scroll events while a
  // smooth scrollTo is still in flight.
  private debouncedNativeScrollReset = debounce(() => {
    if (this.isScrolling !== 'smooth') {
      // read before `reset`, which ends the 'native' phase and clears it
      const hasNativeScrolled = this._hasNativeScrolled

      this.internalReset()
      this.emit()

      // Only when the page scrolled: a gesture that moved nothing has no end
      // to announce, and a browser's own `scrollend` doesn't fire for it.
      // ponytail: reuses the 400ms settle window, so the polyfilled event lands
      // later than a browser's own (~100ms). Give it its own shorter debounce if
      // that latency shows up.
      if (hasNativeScrolled && !this.supportsScrollend) {
        this.scheduleScrollendEvent()
      }
    }
  }, 400)

  private onScrollEnd = (e: Event | CustomEvent) => {
    if (e instanceof CustomEvent) return
    // window-level listener: ignore scrollend from any other scroller
    const wrapper = this.options.wrapper
    if (e.target !== (wrapper === window ? document : wrapper)) return

    if (this.isScrolling === 'smooth' || this.isScrolling === false) {
      e.stopPropagation()
    }
  }

  private onOverflowStyleChange = (changed: { x: boolean; y: boolean }) => {
    if (changed.x) this.x.reset()
    if (changed.y) this.y.reset()
    // The other axis may still be mid-flight (multi-axis): leave it and its
    // scrollTo lock alone. Otherwise settle instance state — isScrolling and
    // the lenis-scrolling/lenis-smooth classes, the scrollTo lock, the debounce
    if (!this.isAnyAxisAnimating) this.internalReset()
  }

  private internalReset() {
    this.debouncedNativeScrollReset.cancel()

    // A reset interrupts any in-flight `scrollTo` — release its operation lock
    // (a manual `lock()` survives; only the scrollTo-scoped lock is dropped).
    this.scrollToLocked = false

    this.isScrolling = false
    this.x.reset()
    this.y.reset()
  }

  // ─── scrollTo pipeline ───

  /**
   * Resolve a `scrollTo` target into the concrete `{ axis, target }` pairs to
   * drive. A bare `{ x?, y? }` (or an element in `'both'` mode) yields one
   * entry per axis; everything else yields a single entry on the active axis.
   * Returns `[]` when there's nothing to scroll (e.g. unresolved selector).
   */
  private resolveScrollTargets(
    _target: number | string | HTMLElement | { x?: number; y?: number },
    options: ScrollToOptions
  ): { axis: Axis; target: number }[] {
    // Per-axis offset: a scalar applies to every axis, `{ x?, y? }` per axis.
    const offsetFor = (axis: Axis) => this.resolveOffset(options.offset, axis)
    const active = this.activeAxis

    // 2D dispatch — bare `{ x?, y? }` object (excluding HTMLElement).
    if (
      typeof _target === 'object' &&
      _target !== null &&
      !(_target instanceof HTMLElement)
    ) {
      const { x, y } = _target
      const targets: { axis: Axis; target: number }[] = []
      if (x !== undefined)
        targets.push({ axis: this.x, target: x + offsetFor(this.x) })
      if (y !== undefined)
        targets.push({ axis: this.y, target: y + offsetFor(this.y) })
      return targets
    }

    // Keywords — single-axis semantics (active axis). `top`/`left`/`start`/`#` → 0,
    // `bottom`/`right`/`end` → maxScroll. Users wanting 2D keyword semantics pass `{ x, y }`.
    if (typeof _target === 'string') {
      if (['top', 'left', 'start', '#'].includes(_target)) {
        return [{ axis: active, target: offsetFor(active) }]
      }
      if (['bottom', 'right', 'end'].includes(_target)) {
        return [{ axis: active, target: active.maxScroll + offsetFor(active) }]
      }
    }

    // Resolve a selector / HTMLElement to a `node`
    let node: Element | null = null
    if (typeof _target === 'string') {
      if (_target.startsWith('#')) {
        // getElementById accepts any valid HTML id (e.g. `#footnote-†`),
        // querySelector would reject it as an invalid CSS selector
        node = document.getElementById(_target.slice(1))

        if (!node) {
          try {
            // a selector that starts with an id (e.g. `#section .title`)
            node = document.querySelector(_target)
          } catch {
            // neither an id on the page nor a valid selector
          }
        }
      } else {
        node = document.querySelector(_target)
      }

      if (!node) {
        if (_target === '#top') {
          return [{ axis: active, target: offsetFor(active) }]
        }
        console.warn('Lenis: Target not found', _target)
        return []
      }
    } else if (_target instanceof HTMLElement && _target.nodeType) {
      node = _target
    }

    if (node) {
      if (this.options.orientation === 'both') {
        // 2D: scroll the element into view on both axes.
        return [
          {
            axis: this.x,
            target: this.resolveElementTarget(node, this.x, offsetFor(this.x)),
          },
          {
            axis: this.y,
            target: this.resolveElementTarget(node, this.y, offsetFor(this.y)),
          },
        ]
      }
      return [
        {
          axis: active,
          target: this.resolveElementTarget(node, active, offsetFor(active)),
        },
      ]
    }

    // Bare number
    if (typeof _target === 'number') {
      return [{ axis: active, target: _target + offsetFor(active) }]
    }

    return []
  }

  /** Resolve the `offset` option to a number for a given axis. */
  private resolveOffset(offset: ScrollToOptions['offset'], axis: Axis): number {
    if (typeof offset === 'number') return offset
    if (!offset) return 0
    return (axis.axis === 'x' ? offset.x : offset.y) ?? 0
  }

  /**
   * Resolve an `Element`'s bounding rect to a numeric scroll target on the given
   * `axis`, accounting for wrapper offset (nested Lenis), `scroll-margin` on the
   * target, `scroll-padding` on the container, and the caller-provided `offset`.
   */
  private resolveElementTarget(
    node: Element,
    axis: Axis,
    offset: number
  ): number {
    let adjustedOffset = offset

    if (this.options.wrapper !== window) {
      // nested scroll offset correction, the content starts inside the border
      const wrapperRect = this.rootElement.getBoundingClientRect()
      adjustedOffset -=
        axis.axis === 'x'
          ? wrapperRect.left + this.rootElement.clientLeft
          : wrapperRect.top + this.rootElement.clientTop
    }

    const rect = node.getBoundingClientRect()

    // Account for scroll-margin CSS property on the target element
    const targetStyle = getComputedStyle(node)
    const scrollMargin =
      axis.axis === 'x'
        ? Number.parseFloat(targetStyle.scrollMarginLeft)
        : Number.parseFloat(targetStyle.scrollMarginTop)

    // Account for scroll-padding CSS property on the scroll container.
    // Percentages resolve against the scrollport dimension on the axis.
    const containerStyle = getComputedStyle(this.rootElement)
    const scrollPaddingRaw =
      axis.axis === 'x'
        ? containerStyle.scrollPaddingLeft
        : containerStyle.scrollPaddingTop
    const scrollPadding = scrollPaddingRaw.endsWith('%')
      ? (Number.parseFloat(scrollPaddingRaw) / 100) *
        this.scrollingBox.measured[
          axis.axis === 'x' ? 'clientWidth' : 'clientHeight'
        ]
      : Number.parseFloat(scrollPaddingRaw)

    return (
      (axis.axis === 'x' ? rect.left : rect.top) +
      axis.rawScroll -
      (Number.isNaN(scrollMargin) ? 0 : scrollMargin) -
      (Number.isNaN(scrollPadding) ? 0 : scrollPadding) +
      adjustedOffset
    )
  }

  /**
   * Run one logical `scrollTo` across one or more axes as a single operation:
   * `userData`, `lock`, and the `onStart` / `onComplete` callbacks apply once
   * for the whole call, not once per driven axis. Each axis still animates on
   * its own `Animate` instance under the hood; this layer coordinates their
   * shared lifecycle — `onStart` fires once when the first axis starts and
   * `onComplete` once when the last axis settles.
   *
   * Resolves `true` once every axis reaches its target, `false` as soon as any
   * axis is interrupted (gesture, reset, destroy) or there's nothing to scroll.
   */
  private dispatchScrollTo(
    targets: { axis: Axis; target: number }[],
    {
      onStart,
      onComplete,
      userData,
      lock = false,
      ...options
    }: ScrollToOptions = {}
  ): Promise<boolean> {
    if (targets.length === 0) return Promise.resolve(false)

    // Operation-scoped userData: stays readable through every scroll callback
    // until the whole operation finishes (not wiped when the first axis lands).
    this.userData = userData ?? {}
    const id = ++this._scrollToId

    // Operation-scoped lock: suppress gestures (on both axes) for the lifetime
    // of the call, then release when it completes (or when `reset` interrupts it).
    if (lock) this.scrollToLocked = true

    let started = false
    let pending = targets.length

    const handleStart = () => {
      if (started) return
      started = true
      onStart?.(this)
    }

    return new Promise((resolve) => {
      const handleComplete = () => {
        if (--pending > 0) return
        // Another scroll may have started since, from a `scroll` listener or on
        // the other axis: `userData` and the lock are then its own, unless it
        // was interrupted. The lock is released even if this scroll didn't take
        // it: it may have replaced a locked one, which never releases it.
        if (id === this._scrollToId || !this.isAnyAxisAnimating) {
          this.userData = {}
          this.scrollToLocked = false
        }
        onComplete?.(this)
        resolve(true)
      }

      for (const { axis, target } of targets) {
        this.scrollAxisTo(axis, target, {
          ...options,
          onStart: handleStart,
          onComplete: handleComplete,
          onCancel: () => resolve(false),
        })
      }
    })
  }

  /**
   * Drive a single `axis` to a numeric `target` — the per-axis animation state
   * machine (infinite-wrap, clamp, `immediate` vs animated branches, the
   * `onStart` / `onUpdate` / `onComplete` hooks). Lenis-level state
   * (`isScrolling`, `emit`, scrollend dispatch) lives on `this` and is shared.
   *
   * Operation-level concerns — `userData`, `lock`, and firing the *caller's*
   * `onStart` / `onComplete` exactly once — are owned by {@link dispatchScrollTo},
   * which is the only caller. The `onStart` / `onComplete` passed here are that
   * orchestrator's per-axis settle hooks.
   */
  private scrollAxisTo(
    axis: Axis,
    _target: number,
    {
      immediate = false,
      programmatic = true,
      lerp = programmatic ? this.options.programmatic.lerp : undefined,
      duration = programmatic ? this.options.programmatic.duration : undefined,
      easing = programmatic ? this.options.programmatic.easing : undefined,
      onStart,
      onComplete,
      onCancel,
    }: ScrollToOptions & { onCancel?: () => void } = {}
  ) {
    if (this.prefersReducedMotion) {
      if (programmatic) {
        // jump cut instead of animation
        immediate = true
      } else {
        // 1:1 input tracking, same mechanism as touch-smooth finger tracking
        lerp = 1
        duration = undefined
        easing = undefined
      }
    }

    let target = _target

    if (this.options.infinite) {
      if (programmatic) {
        // teleport, not motion — sync the velocity history alongside
        axis.rawTargetScroll = axis.rawScroll = axis.rawLastScroll = axis.scroll

        const distance = target - axis.rawScroll

        if (distance > axis.maxScroll / 2) {
          target -= axis.maxScroll
        } else if (distance < -axis.maxScroll / 2) {
          target += axis.maxScroll
        }
      }
    } else {
      target = clamp(0, target, axis.maxScroll)
    }

    // a call from outside replaces a running scroll, even to the same target.
    // A gesture at the limit must not: it would restart the scroll each time
    const replacesScroll = programmatic && axis.animate.isRunning

    if (target === axis.rawTargetScroll && !replacesScroll) {
      onStart?.(this)
      onComplete?.(this)
      this.scheduleScrollendEvent()
      return
    }

    if (immediate) {
      onStart?.(this)
      axis.rawScroll = axis.rawTargetScroll = target
      axis.setScroll(axis.scroll)
      axis.reset()
      if (!this.isAnyAxisAnimating) this.isScrolling = false
      this.preventNextNativeScrollEvent()
      this.emit()
      onComplete?.(this)

      this.scheduleScrollendEvent()
      return
    }

    if (!programmatic) {
      axis.rawTargetScroll = target
    }

    // flip to easing/time based animation if at least one of them is provided
    if (typeof duration === 'number' && typeof easing !== 'function') {
      easing = defaultEasing
    } else if (typeof easing === 'function' && typeof duration !== 'number') {
      duration = 1
    }

    axis.animate.fromTo(axis.rawScroll, target, {
      duration,
      easing,
      lerp,
      onCancel,
      onStart: () => {
        this.isScrolling = 'smooth'
        onStart?.(this)
      },
      onUpdate: (value: number, completed: boolean) => {
        this.isScrolling = 'smooth'

        // rotate the history slot, then write — velocity/direction derive
        axis.rawLastScroll = axis.rawScroll
        axis.rawScroll = value
        // DOM write and `scroll` event are consolidated into one of each per frame in `Lenis.raf`.

        if (programmatic) {
          // wheel during programmatic should stop it
          axis.rawTargetScroll = value
        }

        if (completed) {
          // Write the final value before reset() reads the DOM back, as the
          // immediate branch does. Otherwise reset() picks up the previous
          // frame's position, which Safari floors, so it stops 1px short.
          this.flushScroll()
          axis.reset()
          if (!this.isAnyAxisAnimating) this.isScrolling = false
          this.emit()
          onComplete?.(this)

          this.scheduleScrollendEvent()

          // avoid emitting event twice
          this.preventNextNativeScrollEvent()
        }
      },
    })

    this.startRaf()
  }

  /**
   * Apply the current per-axis scroll values to the wrapper in one call, only
   * writing the coordinate for each axis that's live (per `orientation`). This
   * avoids double-writes when both axes animate in `'both'` mode and avoids
   * clobbering the user's manual scroll on the inactive axis in single-axis mode.
   */
  private flushScroll() {
    const opts: { left?: number; top?: number; behavior: ScrollBehavior } = {
      behavior: 'instant',
    }
    if (this.options.orientation !== 'vertical') opts.left = this.x.scroll
    if (this.options.orientation !== 'horizontal') opts.top = this.y.scroll
    this.options.wrapper.scrollTo(opts)
  }

  // ─── scrollend plumbing ───

  /**
   * Queue a `scrollend` for the next frame — the frame's delay lets the browser
   * flush the final scroll position first, so listeners read the settled value.
   *
   * Coalescing and the re-check are what keep this to one event per actual end:
   * both axes of a 2D `scrollTo` landing together collapse into a single frame,
   * and a scroll that restarts before the frame lands (a held drag whose lerp
   * settles between two `touchmove`s) never ended at all.
   */
  private scheduleScrollendEvent() {
    if (this._scrollendRafId !== null) return

    this._scrollendRafId = requestAnimationFrame(() => {
      this._scrollendRafId = null
      if (this.isScrolling) return
      this.dispatchScrollendEvent()
    })
  }

  private dispatchScrollendEvent = () => {
    this.options.wrapper.dispatchEvent(
      new CustomEvent('scrollend', {
        bubbles: this.options.wrapper === window,
        detail: {
          lenis: this,
        },
      })
    )
  }

  private preventNextNativeScrollEvent() {
    this._preventNextNativeScrollEvent = true

    requestAnimationFrame(() => {
      this._preventNextNativeScrollEvent = false
    })
  }

  // ─── class names ───

  private updateClassName() {
    this.cleanUpClassName()

    this.className.split(' ').forEach((className) => {
      this.rootElement.classList.add(className)
    })
  }

  private cleanUpClassName() {
    for (const className of Array.from(this.rootElement.classList)) {
      if (className === 'lenis' || className.startsWith('lenis-')) {
        this.rootElement.classList.remove(className)
      }
    }
  }
}

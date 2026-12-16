import { version } from '../../../package.json'
import { Animate } from './animate'
import { Dimensions } from './dimensions'
import { Emitter } from './emitter'
import { resolveLinkClick } from './links'
import { clamp, modulo } from './maths'
import {
  getNestedOrientation,
  hasNestedScroll,
  isNestedAdoptable,
} from './nested-scroll'
import { resolveScrollTarget } from './scroll-target'
import { isTouchOnSelectionHandle } from './selection-handle'
import type {
  LenisEvent,
  LenisOptions,
  ScrollCallback,
  Scrolling,
  ScrollToOptions,
  UserData,
  VirtualScrollCallback,
  VirtualScrollData,
} from './types'
import { VirtualScroll } from './virtual-scroll'

// Technical explanation
// - listen to 'wheel' events
// - prevent 'wheel' event to prevent scroll
// - normalize wheel delta
// - add delta to targetScroll
// - animate scroll to targetScroll (smooth context)
// - if animation is not running, listen to 'scroll' events (native context)

type OptionalPick<T, F extends keyof T> = Omit<T, F> & Partial<Pick<T, F>>
type LenisScrollEvent = (WheelEvent | TouchEvent) & {
  lenisStopPropagation?: boolean
}

const defaultEasing = (t: number) => Math.min(1, 1.001 - 2 ** (-10 * t))

// Every live instance keyed by its root element: the lookup behind `Lenis.get`
// and the guard that keeps `allowNestedScroll: 'smooth'` from adopting an
// element twice (or one that already has a manual instance).
const instancesRegistry = new WeakMap<Element, Lenis>()

export class Lenis {
  private _isScrolling: Scrolling = false // true when scroll is animating
  private _isStopped = false // true if user should not be able to scroll - enable/disable programmatically
  private _isLocked = false // same as isStopped but enabled/disabled when scroll reaches target
  private _isManuallyLocked = false // between lock() and unlock()
  private _preventNextNativeScrollEvent = false
  private _resetVelocityTimeout: ReturnType<typeof setTimeout> | null = null
  private _rafId: number | null = null
  private _isDraggingSelection = false // true while a touch is dragging an iOS selection handle
  // Instances adopted via `allowNestedScroll: 'smooth'`, advanced by this instance's raf
  private readonly nestedInstances = new Set<Lenis>()
  private _nestedSweepFrame = 0 // frame counter gating the disconnect sweep
  // the instance that created this one via `allowNestedScroll: 'smooth'`
  private _adopter: Lenis | null = null
  // `.matches` is read at scroll time so preference changes apply live, no listener needed
  private readonly reducedMotionMediaQuery = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  )
  private readonly abortController = new AbortController()

  /**
   * Whether or not the user is touching the screen
   */
  isTouching?: boolean
  /**
   * Whether or not the device is running iOS
   */
  isIos: boolean
  /**
   * The time in ms since the lenis instance was created
   */
  time = 0
  /**
   * User data that will be forwarded through the scroll event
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
   * The last velocity of the scroll
   */
  lastVelocity = 0
  /**
   * The current velocity of the scroll
   */
  velocity = 0
  /**
   * The direction of the scroll
   */
  direction: 1 | -1 | 0 = 0
  /**
   * The options passed to the lenis instance
   */
  options: OptionalPick<
    Required<LenisOptions>,
    | 'duration'
    | 'easing'
    | 'prevent'
    | 'virtualScroll'
    | '__experimental__naiveDimensions'
  >
  /**
   * The target scroll value
   */
  targetScroll: number
  /**
   * The animated scroll value
   */
  animatedScroll: number

  // These are instantiated here as they don't need information from the options
  private readonly animate = new Animate()
  private readonly emitter = new Emitter()
  // These are instantiated in the constructor as they need information from the options
  readonly dimensions: Dimensions // This is not private because it's used in the Snap class
  private readonly virtualScroll: VirtualScroll

  /**
   * The Lenis instance mounted on `element`, created manually or adopted via
   * `allowNestedScroll: 'smooth'`, if any
   *
   * @param element The wrapper element (use `document.documentElement` for the window instance)
   */
  static get(element: Element): Lenis | undefined {
    return instancesRegistry.get(element)
  }

  constructor({
    wrapper = window,
    content = document.documentElement,
    eventsTarget = wrapper,
    smoothWheel = true,
    syncTouch = false,
    syncTouchLerp = 0.075,
    touchInertiaExponent = 1.7,
    duration, // in seconds
    easing,
    lerp = 0.1,
    infinite = false,
    orientation = 'vertical', // vertical, horizontal
    gestureOrientation = orientation === 'horizontal' ? 'both' : 'vertical', // vertical, horizontal, both
    touchMultiplier = 1,
    wheelMultiplier = 1,
    autoResize = true,
    prevent,
    virtualScroll,
    overscroll = true,
    autoRaf = false,
    anchors = false,
    autoToggle = false, // https://caniuse.com/?search=transition-behavior
    allowNestedScroll = false,
    __experimental__naiveDimensions = false,
    naiveDimensions = __experimental__naiveDimensions,
    stopInertiaOnNavigate = false,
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

    if (syncTouch === true) {
      window.lenis.touch = true
    }

    this.isIos = /(iPad|iPhone|iPod)/g.test(navigator.userAgent)

    // Check if wrapper is <html>, fallback to window
    if (!wrapper || wrapper === document.documentElement) {
      wrapper = window
    }

    // flip to easing/time based animation if at least one of them is provided
    if (typeof duration === 'number' && typeof easing !== 'function') {
      easing = defaultEasing
    } else if (typeof easing === 'function' && typeof duration !== 'number') {
      duration = 1
    }

    // Setup options
    this.options = {
      wrapper,
      content,
      eventsTarget,
      smoothWheel,
      syncTouch,
      syncTouchLerp,
      touchInertiaExponent,
      duration,
      easing,
      lerp,
      infinite,
      gestureOrientation,
      orientation,
      touchMultiplier,
      wheelMultiplier,
      autoResize,
      prevent,
      virtualScroll,
      overscroll,
      autoRaf,
      anchors,
      autoToggle,
      allowNestedScroll,
      naiveDimensions,
      stopInertiaOnNavigate,
      respectReducedMotion,
    }

    // Setup dimensions instance
    this.dimensions = new Dimensions(wrapper, content, { autoResize })

    // Setup class name
    this.updateClassName()

    // Set the initial scroll value for all scroll information
    this.targetScroll = this.animatedScroll = this.actualScroll

    // Add event listeners with shared AbortSignal for atomic cleanup
    const { signal } = this.abortController

    this.options.wrapper.addEventListener('scroll', this.onNativeScroll, {
      signal,
    })

    this.options.wrapper.addEventListener('scrollend', this.onScrollEnd, {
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

    // Setup virtual scroll instance
    this.virtualScroll = new VirtualScroll(eventsTarget as HTMLElement, {
      touchMultiplier,
      wheelMultiplier,
    })
    this.virtualScroll.on('scroll', this.onVirtualScroll)

    if (this.options.autoToggle) {
      this.checkOverflow()
      this.rootElement.addEventListener('transitionend', this.onTransitionEnd, {
        signal,
      })
    }

    instancesRegistry.set(this.rootElement, this)
  }

  /**
   * Destroy the lenis instance, remove all event listeners and clean up the class name
   */
  destroy() {
    // adopted nested instances live and die with their adopter
    for (const child of this.nestedInstances) {
      child.destroy()
    }
    this.nestedInstances.clear()

    if (instancesRegistry.get(this.rootElement) === this) {
      instancesRegistry.delete(this.rootElement)
    }

    this.emitter.destroy()

    if (this._resetVelocityTimeout !== null) {
      clearTimeout(this._resetVelocityTimeout)
      this._resetVelocityTimeout = null
    }

    this.abortController.abort()
    this.virtualScroll.destroy()
    this.dimensions.destroy()

    this.cleanUpClassName()

    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId)
      this._rafId = null
    }
  }

  /**
   * Add an event listener for the given event and callback
   *
   * @param event Event name
   * @param callback Callback function
   * @returns Unsubscribe function
   */
  on(event: 'scroll', callback: ScrollCallback): () => void
  on(event: 'virtual-scroll', callback: VirtualScrollCallback): () => void
  on(event: LenisEvent, callback: ScrollCallback | VirtualScrollCallback) {
    return this.emitter.on(event, callback as (...args: unknown[]) => void)
  }

  /**
   * Remove an event listener for the given event and callback
   *
   * @param event Event name
   * @param callback Callback function
   */
  off(event: 'scroll', callback: ScrollCallback): void
  off(event: 'virtual-scroll', callback: VirtualScrollCallback): void
  off(event: LenisEvent, callback: ScrollCallback | VirtualScrollCallback) {
    return this.emitter.off(event, callback as (...args: unknown[]) => void)
  }

  private onScrollEnd = (e: Event | CustomEvent) => {
    if (!(e instanceof CustomEvent)) {
      if (this.isScrolling === 'smooth' || this.isScrolling === false) {
        e.stopPropagation()
      }
    }
  }

  private dispatchScrollendEvent = () => {
    this.options.wrapper.dispatchEvent(
      new CustomEvent('scrollend', {
        bubbles: this.options.wrapper === window,
        detail: {
          lenisScrollEnd: true,
        },
      })
    )
  }

  get overflow() {
    const style = getComputedStyle(this.rootElement)
    return this.isHorizontal ? style.overflowX : style.overflowY
  }

  private checkOverflow() {
    const { overflow } = this
    if (overflow === 'hidden' || overflow === 'clip') {
      this.internalStop()
    } else {
      this.internalStart()
    }
  }

  private onTransitionEnd = (event: TransitionEvent) => {
    if (
      event.propertyName?.includes('overflow') &&
      event.target === this.rootElement
    ) {
      this.checkOverflow()
    }
  }

  private setScroll(scroll: number) {
    // behavior: 'instant' bypasses the scroll-behavior CSS property
    if (this.isHorizontal) {
      this.options.wrapper.scrollTo({ left: scroll, behavior: 'instant' })
    } else {
      this.options.wrapper.scrollTo({ top: scroll, behavior: 'instant' })
    }
  }

  private onClick = (event: PointerEvent | MouseEvent) => {
    const action = resolveLinkClick(event, {
      anchors: Boolean(this.options.anchors),
      stopInertiaOnNavigate: this.options.stopInertiaOnNavigate,
    })

    if (action.type === 'anchor') {
      const options =
        typeof this.options.anchors === 'object' && this.options.anchors
          ? this.options.anchors
          : undefined
      this.scrollTo(action.target, options)
    } else if (action.type === 'navigate') {
      this.internalReset()
    }
  }

  private onPointerDown = (event: PointerEvent | MouseEvent) => {
    if (event.button === 1) {
      this.internalReset()
    }
  }

  private onVirtualScroll = (data: VirtualScrollData) => {
    if (
      typeof this.options.virtualScroll === 'function' &&
      this.options.virtualScroll(data) === false
    ) {
      return
    }

    const { deltaX, deltaY, event } = data
    const scrollEvent = event as LenisScrollEvent

    this.emitter.emit('virtual-scroll', { deltaX, deltaY, event })

    // keep zoom feature
    if (event.ctrlKey) return
    if (scrollEvent.lenisStopPropagation) return

    const isTouch = event.type.includes('touch')
    const isWheel = event.type.includes('wheel')

    // If the touch grabbed an iOS text-selection handle, let the OS adjust the
    // selection instead of scrolling. Latched on touchstart, held until touchend.
    if (isTouch && this.isIos) {
      if (event.type === 'touchstart') {
        this._isDraggingSelection = isTouchOnSelectionHandle(
          event as TouchEvent
        )
      }
      if (this._isDraggingSelection) {
        if (event.type === 'touchend') this._isDraggingSelection = false
        return
      }
    }

    this.isTouching = event.type === 'touchstart' || event.type === 'touchmove'

    const isClickOrTap = deltaX === 0 && deltaY === 0

    const isTapToStop =
      this.options.syncTouch &&
      isTouch &&
      event.type === 'touchstart' &&
      isClickOrTap &&
      !this.isStopped &&
      !this.isLocked

    if (isTapToStop) {
      this.internalReset()
      return
    }

    // most likely a touchpad gesture, this keeps prev/next page navigation working
    const isUnknownGesture =
      (this.options.gestureOrientation === 'vertical' && deltaY === 0) ||
      (this.options.gestureOrientation === 'horizontal' && deltaX === 0)

    const isSmoothNested = this.options.allowNestedScroll === 'smooth'

    if (isClickOrTap) {
      return
    }

    // With `allowNestedScroll: 'smooth'` an off-axis gesture (e.g. a horizontal
    // swipe on a vertical page) can be aimed at a nested scroller, so it has to
    // reach the adoption logic below. It returns either way.
    if (isUnknownGesture && !isSmoothNested) {
      return
    }

    const gestureOrientation =
      Math.abs(deltaX) >= Math.abs(deltaY) ? 'horizontal' : 'vertical'

    // An adopted instance only takes gestures along its own axis. The others
    // go through untouched: native scroll, or the parent instance.
    if (
      this._adopter &&
      gestureOrientation !== (this.isHorizontal ? 'horizontal' : 'vertical')
    ) {
      return
    }

    // catch if scrolling on nested scroll elements
    let composedPath = event.composedPath()
    composedPath = composedPath.slice(0, composedPath.indexOf(this.rootElement)) // remove parent elements

    const prevent = this.options.prevent

    const isPrevented = (node: HTMLElement) =>
      (typeof prevent === 'function' && prevent(node)) ||
      node.hasAttribute?.('data-lenis-prevent') ||
      (gestureOrientation === 'vertical' &&
        node.hasAttribute?.('data-lenis-prevent-vertical')) ||
      (gestureOrientation === 'horizontal' &&
        node.hasAttribute?.('data-lenis-prevent-horizontal')) ||
      (isTouch && node.hasAttribute?.('data-lenis-prevent-touch')) ||
      (isWheel && node.hasAttribute?.('data-lenis-prevent-wheel'))

    const nestedNode = composedPath.find(
      (node) =>
        node instanceof HTMLElement &&
        (isPrevented(node) ||
          (this.options.allowNestedScroll &&
            hasNestedScroll(node, {
              deltaX,
              deltaY,
            })))
    ) as HTMLElement | undefined

    if (nestedNode) {
      // `allowNestedScroll: 'smooth'`: mount a Lenis instance on the nested
      // scroller and hand it this gesture, so even the first tick is smooth.
      // From the next gesture on, its own listeners run first and flag the
      // event with `lenisStopPropagation`.
      if (
        isSmoothNested &&
        ((isWheel && this.options.smoothWheel) ||
          (isTouch && this.options.syncTouch)) &&
        // a prevented node (the scroller itself or any ancestor up to this
        // instance's root) keeps native scroll
        !composedPath
          .slice(composedPath.indexOf(nestedNode))
          .some((node) => node instanceof HTMLElement && isPrevented(node)) &&
        isNestedAdoptable(nestedNode, instancesRegistry.has(nestedNode))
      ) {
        this.adoptNestedScroller(nestedNode, data)
      }
      return
    }

    if (isUnknownGesture) {
      return
    }

    const isSmooth =
      (this.options.syncTouch && isTouch) ||
      (this.options.smoothWheel && isWheel)

    // A native touch pan that is already under way can't be stopped: its
    // touchmove events are not cancelable, and on iOS the page follows the
    // finger whatever is written to it. The lock yields to it instead of
    // animating against the finger (#315)
    const isNativePan =
      !isSmooth && event.type === 'touchmove' && !event.cancelable

    if (this.isStopped || (this.isLocked && !isNativePan)) {
      if (event.cancelable) {
        event.preventDefault()
      }
      return
    }

    if (!isSmooth) {
      this.isScrolling = 'native'
      // a locked scrollTo is over when a native pan gets here
      this.isLocked = false
      this.animate.stop()
      // a gesture that does not scroll the page (at a limit, cancelled, or
      // blocked by `touch-action`) brings no native scroll event to end it
      this.settleNativeScrollLater()
      scrollEvent.lenisStopPropagation = true
      return
    }

    let delta = deltaY
    if (this.options.gestureOrientation === 'both') {
      delta = Math.abs(deltaY) > Math.abs(deltaX) ? deltaY : deltaX
    } else if (this.options.gestureOrientation === 'horizontal') {
      delta = deltaX
    }

    if (
      !this.options.overscroll ||
      this.options.infinite ||
      (this.options.wrapper !== window &&
        this.limit > 0 &&
        ((this.animatedScroll > 0 && this.animatedScroll < this.limit) ||
          // adopted instances can be horizontal, so they compare their own
          // axis; others keep comparing deltaY as they always have
          (this.animatedScroll === 0 && (this._adopter ? delta : deltaY) > 0) ||
          (this.animatedScroll === this.limit &&
            (this._adopter ? delta : deltaY) < 0)))
    ) {
      scrollEvent.lenisStopPropagation = true
    }

    if (event.cancelable) {
      event.preventDefault()
    }

    const isSyncTouch = isTouch && this.options.syncTouch
    const isTouchEnd = isTouch && event.type === 'touchend'
    const hasTouchInertia = isTouchEnd

    if (hasTouchInertia) {
      delta =
        Math.sign(delta) *
        Math.abs(this.velocity) ** this.options.touchInertiaExponent
    }

    this.scrollTo(this.targetScroll + delta, {
      programmatic: false,
      ...(isSyncTouch
        ? {
            lerp: hasTouchInertia ? this.options.syncTouchLerp : 1,
          }
        : {
            lerp: this.options.lerp,
            duration: this.options.duration,
            easing: this.options.easing,
          }),
    })
  }

  /**
   * Force lenis to recalculate the dimensions
   */
  resize() {
    this.sweepNestedInstances()
    this.dimensions.resize()
    this.animatedScroll = this.targetScroll = this.actualScroll
    this.emit()
  }

  private emit() {
    this.emitter.emit('scroll', this)
  }

  private onNativeScroll = () => {
    if (this._resetVelocityTimeout !== null) {
      clearTimeout(this._resetVelocityTimeout)
      this._resetVelocityTimeout = null
    }

    if (this._preventNextNativeScrollEvent) {
      this._preventNextNativeScrollEvent = false
      return
    }

    if (this.isScrolling === false || this.isScrolling === 'native') {
      const lastScroll = this.animatedScroll
      this.animatedScroll = this.targetScroll = this.actualScroll
      this.lastVelocity = this.velocity
      this.velocity = this.animatedScroll - lastScroll
      this.direction = Math.sign(
        this.animatedScroll - lastScroll
      ) as Lenis['direction']

      if (!this.isStopped) {
        this.isScrolling = 'native'
      }

      this.emit()

      // also when the event did not move Lenis (`velocity === 0`), or
      // `isScrolling` stays 'native' (#550)
      this.settleNativeScrollLater()
    }
  }

  /**
   * End a native scroll 400ms after the last native scroll event or
   * non-smoothed gesture
   */
  private settleNativeScrollLater() {
    if (this._resetVelocityTimeout !== null) {
      clearTimeout(this._resetVelocityTimeout)
    }

    this._resetVelocityTimeout = setTimeout(() => {
      this._resetVelocityTimeout = null

      // a smooth scroll started since then, and its completion ends it
      if (this.isScrolling === 'smooth') return
      // nothing to end: no emit, as before when the page did not move
      if (this.isScrolling === false && this.velocity === 0) return

      this.lastVelocity = this.velocity
      this.velocity = 0
      this.isScrolling = false
      this.emit()
    }, 400)
  }

  private internalReset() {
    this.isLocked = false
    this.isScrolling = false
    this.animatedScroll = this.targetScroll = this.actualScroll
    this.lastVelocity = this.velocity = 0
    this.animate.stop()
  }

  /**
   * Stop the current scroll animation where it is and sync Lenis to the page
   *
   * Call it before something else scrolls the page, like a client-side router
   * on navigation, so Lenis doesn't carry on toward its previous target.
   */
  reset() {
    this.internalReset()
    this.emit()
  }

  /**
   * Start lenis scroll after it has been stopped
   */
  start() {
    if (!this.isStopped) return

    if (this.options.autoToggle) {
      this.rootElement.style.removeProperty('overflow')
      return
    }

    this.internalStart()
  }

  private internalStart() {
    if (!this.isStopped) return

    this.internalReset()
    this.isStopped = false
    this.emit()
  }

  /**
   * Stop lenis scroll
   */
  stop() {
    if (this.isStopped) return

    if (this.options.autoToggle) {
      this.rootElement.style.setProperty('overflow', 'clip')
      return
    }

    this.internalStop()
  }

  private internalStop() {
    if (this.isStopped) return

    this.internalReset()
    this.isStopped = true
    this.emit()
  }

  /**
   * Block wheel and touch gestures until `unlock()`, like
   * `scrollTo(target, { lock: true })` does for the length of its scroll
   *
   * Unlike `stop()`, the page stays scrollable: `scrollTo` and native scrolling
   * (keyboard, scrollbar, a native touch pan already under way) still run.
   */
  lock() {
    this._isManuallyLocked = true
    this.updateClassName()
  }

  /**
   * Release the lock
   */
  unlock() {
    this._isManuallyLocked = false
    this._isLocked = false
    this.updateClassName()
  }

  /**
   * RequestAnimationFrame for lenis
   *
   * @param time The time in ms from an external clock like `requestAnimationFrame` or Tempus
   */
  raf = (time: number) => {
    const lastTime = this.time || time
    this.time = time

    this.animate.advance((time - lastTime) * 0.001)

    // advance adopted nested instances on this clock (they never own a raf loop)
    if (this.nestedInstances.size > 0) {
      for (const child of this.nestedInstances) {
        child.time = lastTime
        child.raf(time)
      }

      // destroy instances whose element left the DOM (unmounted modals,
      // recycled list nodes), checked about once a second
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

  /** Whether this instance or one it adopted has an animation running */
  private get isAnimating(): boolean {
    if (this.animate.isRunning) return true
    for (const child of this.nestedInstances) {
      if (child.isAnimating) return true
    }
    return false
  }

  /** Start the `autoRaf` loop if it is idle */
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
   * Scroll to a target value
   *
   * @param target The target value to scroll to
   * @param options The options for the scroll
   *
   * @example
   * lenis.scrollTo(100, {
   *   offset: 100,
   *   duration: 1,
   *   easing: (t) => 1 - Math.cos((t * Math.PI) / 2),
   *   lerp: 0.1,
   *   onStart: () => {
   *     console.log('onStart')
   *   },
   *   onComplete: () => {
   *     console.log('onComplete')
   *   },
   * })
   */
  scrollTo(
    _target: number | string | Element,
    {
      offset = 0,
      immediate = false,
      lock = false,
      programmatic = true, // called from outside of the class
      lerp = programmatic ? this.options.lerp : undefined,
      duration = programmatic ? this.options.duration : undefined,
      easing = programmatic ? this.options.easing : undefined,
      onStart,
      onComplete,
      force = false, // scroll even if stopped
      userData,
    }: ScrollToOptions = {}
  ) {
    if (this.prefersReducedMotion) {
      if (programmatic) {
        // jump cut instead of animation
        immediate = true
      } else {
        // 1:1 input tracking, same mechanism as syncTouch finger tracking
        lerp = 1
        duration = undefined
        easing = undefined
      }
    }

    // a locked scrollTo ignores the next ones, `lock()` only blocks gestures
    if ((this.isStopped || this._isLocked) && !force) return

    let target = resolveScrollTarget({
      target: _target,
      offset,
      limit: this.limit,
      animatedScroll: this.animatedScroll,
      isHorizontal: this.isHorizontal,
      isWindowWrapper: this.options.wrapper === window,
      rootElement: this.rootElement,
    })

    if (target === undefined) return

    if (this.options.infinite) {
      if (programmatic) {
        this.targetScroll = this.animatedScroll = this.scroll

        const distance = target - this.animatedScroll

        if (distance > this.limit / 2) {
          target -= this.limit
        } else if (distance < -this.limit / 2) {
          target += this.limit
        }
      }
    } else {
      target = clamp(0, target, this.limit)
    }

    if (target === this.targetScroll) {
      onStart?.(this)
      onComplete?.(this)
      return
    }

    this.userData = userData ?? {}

    if (immediate) {
      this.animatedScroll = this.targetScroll = target
      this.setScroll(this.scroll)
      this.internalReset()
      this.preventNextNativeScrollEvent()
      this.emit()
      onComplete?.(this)
      this.userData = {}

      requestAnimationFrame(() => {
        this.dispatchScrollendEvent()
      })
      return
    }

    if (!programmatic) {
      this.targetScroll = target
    }

    // flip to easing/time based animation if at least one of them is provided
    if (typeof duration === 'number' && typeof easing !== 'function') {
      easing = defaultEasing
    } else if (typeof easing === 'function' && typeof duration !== 'number') {
      duration = 1
    }

    this.animate.fromTo(this.animatedScroll, target, {
      duration,
      easing,
      lerp,
      onStart: () => {
        // started
        if (lock) this.isLocked = true
        this.isScrolling = 'smooth'
        onStart?.(this)
      },
      onUpdate: (value: number, completed: boolean) => {
        this.isScrolling = 'smooth'

        // updated
        this.lastVelocity = this.velocity
        this.velocity = value - this.animatedScroll
        this.direction = Math.sign(this.velocity) as Lenis['direction']

        this.animatedScroll = value
        this.setScroll(this.scroll)

        if (programmatic) {
          // wheel during programmatic should stop it
          this.targetScroll = value
        }

        if (!completed) this.emit()

        if (completed) {
          this.internalReset()
          this.emit()
          onComplete?.(this)
          this.userData = {}

          requestAnimationFrame(() => {
            this.dispatchScrollendEvent()
          })

          // avoid emitting event twice
          this.preventNextNativeScrollEvent()
        }
      },
    })

    this.startRaf()
  }

  private preventNextNativeScrollEvent() {
    this._preventNextNativeScrollEvent = true

    requestAnimationFrame(() => {
      this._preventNextNativeScrollEvent = false
    })
  }

  /**
   * Destroy adopted instances whose element left the DOM. `destroy` cascades,
   * so the adopted instances of an unmounted subtree go with it.
   */
  private sweepNestedInstances() {
    for (const child of this.nestedInstances) {
      if (!child.rootElement.isConnected) {
        this.nestedInstances.delete(child)
        child.destroy()
      }
    }
  }

  /**
   * `allowNestedScroll: 'smooth'`: mount a Lenis instance on the nested scroller
   * the user just scrolled, with this instance's config (including
   * `allowNestedScroll`, so it recurses), and hand it the in-flight gesture.
   * The child is advanced by this instance's raf and destroyed with it.
   */
  private adoptNestedScroller(element: HTMLElement, data: VirtualScrollData) {
    // orientation comes from the element's scrollable axis, not the parent.
    // An element scrollable both ways is smoothed vertically; its horizontal
    // gestures stay native.
    const orientation = getNestedOrientation(element)

    // the constructor sets this global for horizontal instances; an adopted
    // carousel should not mark the page as horizontal
    const isPageHorizontal = window.lenis?.horizontal

    const child = new Lenis({
      wrapper: element,
      content: element.firstElementChild ?? element,
      eventsTarget: element,
      orientation,
      gestureOrientation: orientation,
      smoothWheel: this.options.smoothWheel,
      syncTouch: this.options.syncTouch,
      syncTouchLerp: this.options.syncTouchLerp,
      touchInertiaExponent: this.options.touchInertiaExponent,
      duration: this.options.duration,
      easing: this.options.easing,
      lerp: this.options.lerp,
      touchMultiplier: this.options.touchMultiplier,
      wheelMultiplier: this.options.wheelMultiplier,
      autoResize: this.options.autoResize,
      prevent: this.options.prevent,
      overscroll: this.options.overscroll,
      allowNestedScroll: this.options.allowNestedScroll,
      naiveDimensions: this.options.naiveDimensions,
      respectReducedMotion: this.options.respectReducedMotion,
      // page-level concerns stay on the instance the user created
      infinite: false,
      anchors: false,
      autoToggle: false,
      stopInertiaOnNavigate: false,
      // driven by this instance's raf: an own loop would outlive the element
      autoRaf: false,
    })
    child._adopter = this

    if (window.lenis) window.lenis.horizontal = isPageHorizontal

    this.nestedInstances.add(child)

    // For touch, seed the child's tracking with this instance's last touch
    // position so its next touchmove delta is continuous (it never saw the
    // touchstart).
    if (data.event.type.includes('touch')) {
      child.virtualScroll.touchStart.x = this.virtualScroll.touchStart.x
      child.virtualScroll.touchStart.y = this.virtualScroll.touchStart.y
      child.virtualScroll.lastDelta.x = this.virtualScroll.lastDelta.x
      child.virtualScroll.lastDelta.y = this.virtualScroll.lastDelta.y
    }

    child.onVirtualScroll(data)
  }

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
   * The limit which is the maximum scroll value
   */
  get limit() {
    if (this.options.naiveDimensions) {
      if (this.isHorizontal) {
        return this.rootElement.scrollWidth - this.rootElement.clientWidth
      }
      return this.rootElement.scrollHeight - this.rootElement.clientHeight
    }
    return this.dimensions.limit[this.isHorizontal ? 'x' : 'y']
  }

  /**
   * Whether or not the scroll is horizontal
   */
  get isHorizontal() {
    return this.options.orientation === 'horizontal'
  }

  /**
   * The actual scroll value
   */
  get actualScroll() {
    // value browser takes into account
    // it has to be this way because of DOCTYPE declaration
    const wrapper = this.options.wrapper as Window | HTMLElement

    return this.isHorizontal
      ? ((wrapper as Window).scrollX ?? (wrapper as HTMLElement).scrollLeft)
      : ((wrapper as Window).scrollY ?? (wrapper as HTMLElement).scrollTop)
  }

  /**
   * The current scroll value
   */
  get scroll() {
    return this.options.infinite
      ? modulo(this.animatedScroll, this.limit)
      : this.animatedScroll
  }

  /**
   * The progress of the scroll relative to the limit
   */
  get progress() {
    // avoid progress to be NaN
    return this.limit === 0 ? 1 : this.scroll / this.limit
  }

  /**
   * Current scroll state
   */
  get isScrolling() {
    return this._isScrolling
  }

  private set isScrolling(value: Scrolling) {
    if (this._isScrolling !== value) {
      this._isScrolling = value
      this.updateClassName()
    }
  }

  /**
   * Check if lenis is stopped
   */
  get isStopped() {
    return this._isStopped
  }

  private set isStopped(value: boolean) {
    if (this._isStopped !== value) {
      this._isStopped = value
      this.updateClassName()
    }
  }

  /**
   * Check if lenis is locked
   */
  get isLocked() {
    return this._isLocked || this._isManuallyLocked
  }

  private set isLocked(value: boolean) {
    if (this._isLocked !== value) {
      this._isLocked = value
      this.updateClassName()
    }
  }

  /**
   * Check if lenis is smooth scrolling
   */
  get isSmooth() {
    return this.isScrolling === 'smooth'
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
    if (this.options.autoToggle) className += ' lenis-autoToggle'
    if (this.isStopped) className += ' lenis-stopped'
    if (this.isLocked) className += ' lenis-locked'
    if (this.isScrolling) className += ' lenis-scrolling'
    if (this.isScrolling === 'smooth') className += ' lenis-smooth'
    return className
  }

  private updateClassName() {
    const { classList } = this.rootElement
    classList.add('lenis')
    classList.toggle('lenis-autoToggle', this.options.autoToggle)
    classList.toggle('lenis-stopped', this.isStopped)
    classList.toggle('lenis-locked', this.isLocked)
    classList.toggle('lenis-scrolling', Boolean(this.isScrolling))
    classList.toggle('lenis-smooth', this.isScrolling === 'smooth')
  }

  private cleanUpClassName() {
    this.rootElement.classList.remove(
      'lenis',
      'lenis-autoToggle',
      'lenis-stopped',
      'lenis-locked',
      'lenis-scrolling',
      'lenis-smooth'
    )
  }
}

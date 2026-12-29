import { version } from '../../../package.json'
import { Animate } from './animate'
import { Dimensions } from './dimensions'
import { Emitter } from './emitter'
import { getKeyDelta, usesKey } from './keyboard'
import { clamp, modulo } from './maths'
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
  private _pressedNode: WeakRef<Node> | null = null // the last element pressed, where keys scroll from when nothing has focus
  // `cancelOnNativeScroll`: the last position Lenis wrote, or read from the page
  private _lastKnownScroll = 0
  // `cancelOnNativeScroll`: the page's own inline `overflow-anchor`, to restore
  // after an animation
  private _overflowAnchor: string | null = null
  // `cancelOnNativeScroll` + `anchors`: the browser's own jump to the clicked
  // hash is pending, and must not cancel the animation Lenis started for it
  private _anchorJumpTimeout: ReturnType<typeof setTimeout> | null = null
  // Instances adopted via `allowNestedScroll: 'smooth'`, advanced by this instance's raf
  private readonly nestedInstances = new Set<Lenis>()
  private _nestedSweepFrame = 0 // frame counter gating the disconnect sweep
  // the instance that created this one via `allowNestedScroll: 'smooth'`
  private _adopter: Lenis | null = null
  // `.matches` is read at scroll time so preference changes apply live, no listener needed
  private readonly reducedMotionMediaQuery = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  )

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
    eventsTarget,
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
    smoothKeyboard = false,
    cancelOnNativeScroll = false,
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

    // not a default parameter: a React ref is `null` on the first render
    eventsTarget ??= wrapper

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
      smoothKeyboard,
      cancelOnNativeScroll,
    }

    // Setup dimensions instance
    this.dimensions = new Dimensions(wrapper, content, { autoResize })

    // Setup class name
    this.updateClassName()

    // Set the initial scroll value for all scroll information
    this.targetScroll = this.animatedScroll = this.actualScroll
    this._lastKnownScroll = this.animatedScroll

    // Add event listeners
    this.options.wrapper.addEventListener('scroll', this.onNativeScroll)

    this.options.wrapper.addEventListener('scrollend', this.onScrollEnd, {
      capture: true,
    })

    if (this.options.anchors || this.options.stopInertiaOnNavigate) {
      this.options.wrapper.addEventListener(
        'click',
        this.onClick as EventListener
      )
    }

    this.options.wrapper.addEventListener(
      'pointerdown',
      this.onPointerDown as EventListener
    )

    // Setup virtual scroll instance
    this.virtualScroll = new VirtualScroll(eventsTarget as HTMLElement, {
      touchMultiplier,
      wheelMultiplier,
    })
    this.virtualScroll.on('scroll', this.onVirtualScroll)

    if (this.options.smoothKeyboard || this.options.cancelOnNativeScroll) {
      // On window whatever the wrapper: the key belongs to the element that
      // has focus, and its own handlers have to run first
      window.addEventListener('keydown', this.onKeyDown)
      window.addEventListener('keydown', this.onKeyDownCapture, {
        capture: true,
      })
      window.addEventListener('pointerdown', this.onPress, { capture: true })
    }

    if (this.options.autoToggle) {
      this.checkOverflow()
      this.rootElement.addEventListener('transitionend', this.onTransitionEnd)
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
    this.animate.stop()

    if (this._resetVelocityTimeout !== null) {
      clearTimeout(this._resetVelocityTimeout)
      this._resetVelocityTimeout = null
    }

    this.clearAnchorJump()

    this.options.wrapper.removeEventListener('scroll', this.onNativeScroll)

    this.options.wrapper.removeEventListener('scrollend', this.onScrollEnd, {
      capture: true,
    })

    this.options.wrapper.removeEventListener(
      'pointerdown',
      this.onPointerDown as EventListener
    )

    if (this.options.anchors || this.options.stopInertiaOnNavigate) {
      this.options.wrapper.removeEventListener(
        'click',
        this.onClick as EventListener
      )
    }

    if (this.options.smoothKeyboard || this.options.cancelOnNativeScroll) {
      window.removeEventListener('keydown', this.onKeyDown)
      window.removeEventListener('keydown', this.onKeyDownCapture, {
        capture: true,
      })
      window.removeEventListener('pointerdown', this.onPress, { capture: true })
    }

    if (this.options.autoToggle) {
      this.rootElement.removeEventListener(
        'transitionend',
        this.onTransitionEnd
      )
    }

    this.virtualScroll.destroy()
    this.dimensions.destroy()

    this.toggleScrollAnchoring(false)
    this.cleanUpClassName()

    if (this._rafId) {
      cancelAnimationFrame(this._rafId)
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
    if (e instanceof CustomEvent) return
    // the listener also catches the scrollend of every scroller inside
    const { wrapper } = this.options
    if (e.target !== (wrapper === window ? document : wrapper)) return

    if (this.isScrolling === 'smooth' || this.isScrolling === false) {
      e.stopPropagation()
    }
  }

  private dispatchScrollendEvent = () => {
    this.options.wrapper.dispatchEvent(
      new CustomEvent('scrollend', {
        bubbles: this.options.wrapper === window,
        // cancelable: false,
        detail: {
          lenisScrollEnd: true,
        },
      })
    )
  }

  get overflow() {
    const property = this.isHorizontal ? 'overflow-x' : 'overflow-y'
    return getComputedStyle(this.rootElement)[
      property as keyof CSSStyleDeclaration
    ] as string
  }

  private checkOverflow() {
    if (['hidden', 'clip'].includes(this.overflow)) {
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

    if (this.options.cancelOnNativeScroll) {
      // read back what the browser applied (rounded to device pixels, clamped
      // to the limit) so onNativeScroll compares like with like
      this._lastKnownScroll = this.actualScroll
    }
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

        // the browser still jumps to the hash after this click, not always
        // before the next frame (Firefox): that jump must not cancel the
        // animation that just started
        if (this.options.cancelOnNativeScroll && this.isSmooth) {
          this.clearAnchorJump()
          this._anchorJumpTimeout = setTimeout(() => {
            this._anchorJumpTimeout = null
          }, 300)
        }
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

  private clearAnchorJump() {
    if (this._anchorJumpTimeout !== null) {
      clearTimeout(this._anchorJumpTimeout)
      this._anchorJumpTimeout = null
    }
  }

  private onPointerDown = (event: PointerEvent | MouseEvent) => {
    if (event.button === 1) {
      this.internalReset()
    }
  }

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
    window.addEventListener('keydown', this.onKeyDown)
  }

  // Turns the keys that scroll a page into the deltas a wheel would send, so
  // they go through the same path: nested scrollers, `data-lenis-prevent`,
  // `stop()`, `lock()` and lenis/snap all apply (`smoothKeyboard` option)
  private onKeyDown = (event: KeyboardEvent) => {
    // `cancelOnNativeScroll` alone: the browser scrolls with the key, Lenis
    // only has to stop the animation it would fight with. The browser animates
    // the key itself, and every Lenis write meanwhile shifts where it lands
    if (
      !this.options.smoothKeyboard &&
      (!this.isSmooth || this.isStopped || this.isLocked)
    ) {
      return
    }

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

    const delta = getKeyDelta(
      event,
      this.isHorizontal ? this.dimensions.width : this.dimensions.height,
      // the target keeps counting past the limit while an infinite scroll runs
      this.options.infinite
        ? modulo(this.targetScroll, this.limit)
        : this.targetScroll,
      this.limit
    )
    if (!delta) return

    this.onVirtualScroll({ ...delta, event }, composedPath)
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

  private onVirtualScroll = (
    data: VirtualScrollData,
    eventPath = data.event.composedPath()
  ) => {
    // a key the browser scrolls with is not a virtual scroll: it only stops the
    // running animation (`cancelOnNativeScroll` without `smoothKeyboard`)
    const isNativeKey =
      data.event.type === 'keydown' && !this.options.smoothKeyboard

    if (
      !isNativeKey &&
      typeof this.options.virtualScroll === 'function' &&
      this.options.virtualScroll(data) === false
    )
      return

    const { deltaX, deltaY, event } = data

    const gesture: VirtualScrollData = { deltaX, deltaY, event }
    if (!isNativeKey) this.emitter.emit('virtual-scroll', gesture)

    // keep zoom feature
    if (event.ctrlKey) return
    // @ts-expect-error
    if (event.lenisStopPropagation) return

    const isTouch = event.type.includes('touch')
    const isWheel = event.type.includes('wheel')
    const isKeyboard = event.type === 'keydown'

    // If the touch grabbed an iOS text-selection handle, let the OS adjust the
    // selection instead of scrolling. Latched on touchstart, held until touchend.
    if (isTouch && this.isIos) {
      if (event.type === 'touchstart') {
        this._isDraggingSelection = this.isTouchOnSelectionHandle(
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

    // const isPullToRefresh =
    //   this.options.gestureOrientation === 'vertical' &&
    //   this.scroll === 0 &&
    //   !this.options.infinite &&
    //   deltaY <= 5 // touch pull to refresh, not reliable yet

    // most likely a touchpad gesture, this keep prev/next page navigation working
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
    const composedPath = eventPath.slice(0, eventPath.indexOf(this.rootElement)) // remove parents elements

    const prevent = this.options.prevent

    const isPrevented = (node: HTMLElement) =>
      (typeof prevent === 'function' && prevent?.(node)) ||
      node.hasAttribute?.('data-lenis-prevent') ||
      (gestureOrientation === 'vertical' &&
        node.hasAttribute?.('data-lenis-prevent-vertical')) ||
      (gestureOrientation === 'horizontal' &&
        node.hasAttribute?.('data-lenis-prevent-horizontal')) ||
      (isTouch && node.hasAttribute?.('data-lenis-prevent-touch')) ||
      (isWheel && node.hasAttribute?.('data-lenis-prevent-wheel')) ||
      (isKeyboard && node.hasAttribute?.('data-lenis-prevent-keyboard'))

    const nestedNode = composedPath.find(
      (node) =>
        node instanceof HTMLElement &&
        (isPrevented(node) ||
          // a key always stays with the scroller it natively scrolls
          ((this.options.allowNestedScroll || isKeyboard) &&
            this.hasNestedScroll(node, {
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
        this.isNestedAdoptable(nestedNode)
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
      (this.options.smoothWheel && isWheel) ||
      (isKeyboard && !isNativeKey)

    // A native touch pan that is already under way can't be stopped: its
    // touchmove events are not cancelable, and on iOS the page follows the
    // finger whatever is written to it. The lock yields to it instead of
    // animating against the finger (#315)
    const isNativePan =
      !isSmooth && event.type === 'touchmove' && !event.cancelable

    let delta = deltaY
    if (this.options.gestureOrientation === 'both') {
      delta = Math.abs(deltaY) > Math.abs(deltaX) ? deltaY : deltaX
    } else if (this.options.gestureOrientation === 'horizontal') {
      delta = deltaX
    }
    // before the lock: lenis/snap can read a gesture made during a page turn
    // once the turn is over
    if (isSmooth) gesture.delta = delta

    if (this.isStopped || (this.isLocked && !isNativePan)) {
      if (event.cancelable) {
        event.preventDefault() // this will stop forwarding the event to the parent, this is problematic
      }
      return
    }

    if (!isSmooth) {
      this.isScrolling = 'native'
      if (isNativeKey) {
        // the key may not move the page (at a limit): forget the old target
        this.animatedScroll = this.targetScroll = this.actualScroll
      }
      // a locked scrollTo is over when a native pan gets here
      this.isLocked = false
      this.animate.stop()
      // a gesture that does not scroll the page (at a limit, cancelled, or
      // blocked by `touch-action`) brings no native scroll event to end it
      this.settleNativeScrollLater()
      // @ts-expect-error
      event.lenisStopPropagation = true
      return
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
      // @ts-expect-error
      event.lenisStopPropagation = true
      // event.stopPropagation()
    } else if (
      isKeyboard &&
      this.options.wrapper !== window &&
      ((delta < 0 && this.animatedScroll <= 0 && this.targetScroll <= 0) ||
        (delta > 0 &&
          this.animatedScroll >= this.limit &&
          this.targetScroll >= this.limit))
    ) {
      const style = getComputedStyle(this.rootElement)
      const overscrollBehavior = this.isHorizontal
        ? style.overscrollBehaviorX
        : style.overscrollBehaviorY

      // Leave native scrolling available unless CSS contains this axis. Some
      // browsers still chain native keyboard scroll despite containment.
      if (overscrollBehavior !== 'contain' && overscrollBehavior !== 'none') {
        return
      }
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
    this._lastKnownScroll = this.animatedScroll
    this.emit()
  }

  private emit() {
    this.emitter.emit('scroll', this)
  }

  /**
   * `cancelOnNativeScroll`: when the page is not where Lenis left it, something
   * else scrolled it during the animation (scrollbar drag, keys, middle-click
   * autoscroll, find in page, a script). It wins: stop the animation, and let
   * its scroll event be handled as a native scroll (#528). A locked instance
   * keeps its animation.
   */
  private yieldToNativeScroll() {
    if (
      !this.options.cancelOnNativeScroll ||
      this.isScrolling !== 'smooth' ||
      this.isLocked
    )
      return

    const scroll = this.actualScroll
    if (scroll === this._lastKnownScroll) return

    if (this._anchorJumpTimeout !== null) {
      // the browser's jump to the anchor Lenis is animating to
      this.clearAnchorJump()
      this._lastKnownScroll = scroll
      return
    }

    this.animate.stop()
    // an infinite scroll counts past the limit: back to the page's position,
    // or the velocity of the native scroll spans the laps
    this.animatedScroll = this.scroll
    this.isScrolling = false
  }

  /**
   * `cancelOnNativeScroll`: no scroll anchoring during an animation.
   *
   * The browser moves the scroll when content above the viewport changes height
   * (an image loads, a header collapses), which reads like a user scroll. With
   * anchoring off, the animation ends where it would without the option, which
   * overwrites that move on its next frame.
   */
  private toggleScrollAnchoring(isAnimating: boolean) {
    const { style } = this.rootElement

    if (isAnimating) {
      this._overflowAnchor = style.getPropertyValue('overflow-anchor')
      style.setProperty('overflow-anchor', 'none')
    } else if (this._overflowAnchor !== null) {
      style.setProperty('overflow-anchor', this._overflowAnchor)
      this._overflowAnchor = null
    }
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

    this.yieldToNativeScroll()

    if (this.isScrolling === false || this.isScrolling === 'native') {
      const lastScroll = this.animatedScroll
      this.animatedScroll = this.targetScroll = this.actualScroll
      this._lastKnownScroll = this.animatedScroll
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
    this._lastKnownScroll = this.animatedScroll
    this.lastVelocity = this.velocity = 0
    this.animate.stop()
    this.clearAnchorJump()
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

    // a scroll made since the last frame, by a script in this one for example,
    // has no scroll event yet and would be overwritten
    this.yieldToNativeScroll()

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

    let target: number | string | Element = _target
    let adjustedOffset = offset

    // keywords
    if (
      typeof target === 'string' &&
      ['top', 'left', 'start', '#'].includes(target)
    ) {
      target = 0
    } else if (
      typeof target === 'string' &&
      ['bottom', 'right', 'end'].includes(target)
    ) {
      target = this.limit
    } else {
      let node: Element | null = null

      if (typeof target === 'string') {
        // getElementById accepts any valid HTML id (e.g. `#footnote-†`),
        // querySelector would reject it as an invalid CSS selector
        node = target.startsWith('#')
          ? document.getElementById(target.slice(1))
          : document.querySelector(target)

        if (!node) {
          if (target === '#top') {
            target = 0
          } else {
            console.warn('Lenis: Target not found', target)
          }
        }
      } else if (target instanceof Element) {
        // Node element
        node = target
      }

      if (node) {
        if (this.options.wrapper !== window) {
          // nested scroll offset correction, the content starts inside the border
          const wrapperRect = this.rootElement.getBoundingClientRect()
          adjustedOffset -= this.isHorizontal
            ? wrapperRect.left + this.rootElement.clientLeft
            : wrapperRect.top + this.rootElement.clientTop
        }

        const rect = node.getBoundingClientRect()

        // Account for scroll-margin CSS property on the target element
        const targetStyle = getComputedStyle(node)
        const scrollMargin = this.isHorizontal
          ? Number.parseFloat(targetStyle.scrollMarginLeft)
          : Number.parseFloat(targetStyle.scrollMarginTop)

        // Account for scroll-padding CSS property on the scroll container,
        // a percentage is relative to the size of the container
        const containerStyle = getComputedStyle(this.rootElement)
        const scrollPaddingValue = this.isHorizontal
          ? containerStyle.scrollPaddingLeft
          : containerStyle.scrollPaddingTop
        let scrollPadding = Number.parseFloat(scrollPaddingValue)
        if (scrollPaddingValue.endsWith('%')) {
          // without a doctype, the size of the viewport is on the body
          const container =
            this.rootElement === document.documentElement &&
            document.compatMode === 'BackCompat'
              ? document.body
              : this.rootElement
          scrollPadding *=
            container[this.isHorizontal ? 'clientWidth' : 'clientHeight'] / 100
        }

        target =
          (this.isHorizontal ? rect.left : rect.top) +
          this.animatedScroll -
          (Number.isNaN(scrollMargin) ? 0 : scrollMargin) -
          (Number.isNaN(scrollPadding) ? 0 : scrollPadding)
      }
    }

    if (typeof target !== 'number') return

    // this scrollTo replaces the one a pending anchor jump belonged to
    this.clearAnchorJump()

    target += adjustedOffset
    // target = Math.round(target)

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

    // Nothing to scroll (#378). Not for a programmatic call while an animation
    // runs: `targetScroll` is then where a wheel is heading, or a position a
    // pending scrollTo is about to leave. Gestures keep the shortcut, so a
    // wheel past the limit does not restart the scroll.
    if (
      target === this.targetScroll &&
      !(programmatic && this.animate.isRunning)
    ) {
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
    } else if (this.options.cancelOnNativeScroll) {
      // a scroll made just before this call has its event still to come: the
      // call is the latest, that event must not cancel it
      this._lastKnownScroll = this.actualScroll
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

  /** Whether a nested scroller can be adopted by `allowNestedScroll: 'smooth'` */
  private isNestedAdoptable(element: HTMLElement) {
    // one instance per element, manual instances included
    if (instancesRegistry.has(element)) return false
    // form fields and editable content keep their native scroll
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      element instanceof HTMLSelectElement ||
      element.isContentEditable
    )
      return false

    return true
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
    const style = getComputedStyle(element)
    const isScrollableX =
      ['auto', 'overlay', 'scroll'].includes(style.overflowX) &&
      element.scrollWidth > element.clientWidth
    const isScrollableY =
      ['auto', 'overlay', 'scroll'].includes(style.overflowY) &&
      element.scrollHeight > element.clientHeight
    const orientation =
      isScrollableX && !isScrollableY ? 'horizontal' : 'vertical'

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
      smoothKeyboard: this.options.smoothKeyboard,
      cancelOnNativeScroll: this.options.cancelOnNativeScroll,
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

  private hasNestedScroll(
    node: HTMLElement,
    { deltaX, deltaY }: { deltaX: number; deltaY: number }
  ) {
    const time = Date.now()

    // @ts-expect-error - _lenis is a custom cache property
    if (!node._lenis) node._lenis = {}
    // @ts-expect-error
    const cache = node._lenis

    let hasOverflowX: boolean | undefined
    let hasOverflowY: boolean | undefined
    let isScrollableX: boolean | undefined
    let isScrollableY: boolean | undefined
    let hasOverscrollBehaviorX: boolean | undefined
    let hasOverscrollBehaviorY: boolean | undefined
    let scrollWidth: number
    let scrollHeight: number
    let clientWidth: number
    let clientHeight: number

    if (time - (cache.time ?? 0) > 2000) {
      cache.time = Date.now()

      const computedStyle = window.getComputedStyle(node)
      cache.computedStyle = computedStyle

      hasOverflowX = ['auto', 'overlay', 'scroll'].includes(
        computedStyle.overflowX
      )
      hasOverflowY = ['auto', 'overlay', 'scroll'].includes(
        computedStyle.overflowY
      )

      hasOverscrollBehaviorX = ['auto'].includes(
        computedStyle.overscrollBehaviorX
      )
      hasOverscrollBehaviorY = ['auto'].includes(
        computedStyle.overscrollBehaviorY
      )

      cache.hasOverflowX = hasOverflowX
      cache.hasOverflowY = hasOverflowY

      if (!(hasOverflowX || hasOverflowY)) return false // if no overflow, it's not scrollable no matter what, early return saves some computations

      scrollWidth = node.scrollWidth
      scrollHeight = node.scrollHeight

      clientWidth = node.clientWidth
      clientHeight = node.clientHeight

      isScrollableX = scrollWidth > clientWidth
      isScrollableY = scrollHeight > clientHeight

      cache.isScrollableX = isScrollableX
      cache.isScrollableY = isScrollableY
      cache.scrollWidth = scrollWidth
      cache.scrollHeight = scrollHeight
      cache.clientWidth = clientWidth
      cache.clientHeight = clientHeight
      cache.hasOverscrollBehaviorX = hasOverscrollBehaviorX
      cache.hasOverscrollBehaviorY = hasOverscrollBehaviorY
    } else {
      isScrollableX = cache.isScrollableX
      isScrollableY = cache.isScrollableY
      hasOverflowX = cache.hasOverflowX
      hasOverflowY = cache.hasOverflowY
      scrollWidth = cache.scrollWidth
      scrollHeight = cache.scrollHeight
      clientWidth = cache.clientWidth
      clientHeight = cache.clientHeight
      hasOverscrollBehaviorX = cache.hasOverscrollBehaviorX
      hasOverscrollBehaviorY = cache.hasOverscrollBehaviorY
    }

    if (!((hasOverflowX && isScrollableX) || (hasOverflowY && isScrollableY))) {
      return false
    }

    const orientation =
      Math.abs(deltaX) >= Math.abs(deltaY) ? 'horizontal' : 'vertical'

    let scroll: number | undefined
    let maxScroll: number | undefined
    let delta: number | undefined
    let hasOverflow: boolean | undefined
    let isScrollable: boolean | undefined
    let hasOverscrollBehavior: boolean | undefined

    if (orientation === 'horizontal') {
      scroll = Math.round(node.scrollLeft)
      maxScroll = scrollWidth - clientWidth
      delta = deltaX

      hasOverflow = hasOverflowX
      isScrollable = isScrollableX
      hasOverscrollBehavior = hasOverscrollBehaviorX
    } else if (orientation === 'vertical') {
      scroll = Math.round(node.scrollTop)
      maxScroll = scrollHeight - clientHeight
      delta = deltaY

      hasOverflow = hasOverflowY
      isScrollable = isScrollableY
      hasOverscrollBehavior = hasOverscrollBehaviorY
    } else {
      return false
    }

    if (!hasOverscrollBehavior && (scroll >= maxScroll || scroll <= 0)) {
      return true
    }

    const willScroll = delta > 0 ? scroll < maxScroll : scroll > 0

    return willScroll && hasOverflow && isScrollable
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
      if (
        this.options.cancelOnNativeScroll &&
        (value === 'smooth' || this._isScrolling === 'smooth')
      ) {
        this.toggleScrollAnchoring(value === 'smooth')
      }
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

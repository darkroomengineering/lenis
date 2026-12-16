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

type OptionalPick<T, F extends keyof T> = Omit<T, F> & Partial<Pick<T, F>>
type LenisScrollEvent = (WheelEvent | TouchEvent) & {
  lenisStopPropagation?: boolean
}

const defaultEasing = (t: number) => Math.min(1, 1.001 - 2 ** (-10 * t))

const MODIFIER_CLASSES = [
  'lenis-autoToggle',
  'lenis-stopped',
  'lenis-locked',
  'lenis-scrolling',
  'lenis-smooth',
] as const

const DEFAULTS = {
  smoothWheel: true,
  syncTouch: false,
  syncTouchLerp: 0.075,
  touchInertiaExponent: 1.7,
  lerp: 0.1,
  infinite: false,
  orientation: 'vertical' as const,
  touchMultiplier: 1,
  wheelMultiplier: 1,
  autoResize: true,
  overscroll: true,
  autoRaf: false,
  anchors: false,
  autoToggle: false,
  allowNestedScroll: false,
  naiveDimensions: false,
  stopInertiaOnNavigate: false,
  respectReducedMotion: true,
}

// Every live instance keyed by its root element: the lookup behind `Lenis.get`
// and the guard that keeps `allowNestedScroll: 'smooth'` from adopting an
// element twice (or one that already has a manual instance).
const instancesRegistry = new WeakMap<Element, Lenis>()

let reducedMotionQuery: MediaQueryList | undefined
const getReducedMotionQuery = () =>
  (reducedMotionQuery ??= window.matchMedia('(prefers-reduced-motion: reduce)'))

function normalizeTiming(
  duration?: number,
  easing?: (t: number) => number
): [number | undefined, ((t: number) => number) | undefined] {
  if (typeof duration === 'number' && typeof easing !== 'function') {
    return [duration, defaultEasing]
  }
  if (typeof easing === 'function' && typeof duration !== 'number') {
    return [1, easing]
  }
  return [duration, easing]
}

export class Lenis {
  #isScrolling: Scrolling = false
  #isStopped = false
  #isLocked = false
  #isManuallyLocked = false
  #preventNextNativeScroll = false
  #resetVelocityTimeout?: ReturnType<typeof setTimeout>
  #rafId: number | null = null
  #isDraggingSelection = false
  #nestedInstances: Set<Lenis> | null = null
  #nestedSweepFrame = 0
  #adopter: Lenis | null = null
  #ac = new AbortController()
  #animate = new Animate()
  #emitter = new Emitter()
  #vs: VirtualScroll

  isTouching?: boolean
  isIos: boolean
  time = 0
  userData: UserData = {}
  lastVelocity = 0
  velocity = 0
  direction: 1 | -1 | 0 = 0
  options: OptionalPick<
    Required<LenisOptions>,
    | 'duration'
    | 'easing'
    | 'prevent'
    | 'virtualScroll'
    | '__experimental__naiveDimensions'
  >
  targetScroll: number
  animatedScroll: number
  readonly dimensions: Dimensions

  static get(element: Element): Lenis | undefined {
    return instancesRegistry.get(element)
  }

  constructor(opts: LenisOptions = {}) {
    window.lenisVersion = version
    const globalLenis = (window.lenis ??= {})
    globalLenis.version = version

    let wrapper = opts.wrapper ?? window
    if (!wrapper || wrapper === document.documentElement) {
      wrapper = window
    }

    const orientation = opts.orientation ?? 'vertical'
    if (orientation === 'horizontal') globalLenis.horizontal = true
    if (opts.syncTouch === true) globalLenis.touch = true

    this.isIos = /(iPad|iPhone|iPod)/g.test(navigator.userAgent)

    const [duration, easing] = normalizeTiming(opts.duration, opts.easing)
    const content = opts.content ?? document.documentElement
    const eventsTarget = opts.eventsTarget ?? wrapper
    const gestureOrientation =
      opts.gestureOrientation ??
      (orientation === 'horizontal' ? 'both' : 'vertical')

    this.options = Object.assign({}, DEFAULTS, opts, {
      wrapper,
      content,
      eventsTarget,
      duration,
      easing,
      gestureOrientation,
      naiveDimensions:
        opts.naiveDimensions ?? opts.__experimental__naiveDimensions ?? false,
    })

    const { signal } = this.#ac
    const { options } = this
    this.dimensions = new Dimensions(wrapper, content, {
      autoResize: options.autoResize,
      signal,
    })

    this.#updateClassName()
    this.targetScroll = this.animatedScroll = this.actualScroll

    const listen = (target: EventTarget, type: string, capture?: boolean) =>
      target.addEventListener(type, this.#onEvent, { capture, signal })

    listen(wrapper, 'scroll')
    listen(wrapper, 'scrollend', true)
    if (options.anchors || options.stopInertiaOnNavigate) {
      listen(wrapper, 'click')
    }
    listen(wrapper, 'pointerdown')

    this.#vs = new VirtualScroll(
      eventsTarget as HTMLElement,
      options,
      this.#onVirtualScroll,
      signal
    )

    if (options.autoToggle) {
      this.#checkOverflow()
      listen(this.rootElement, 'transitionend')
    }

    instancesRegistry.set(this.rootElement, this)
  }

  destroy() {
    if (this.#nestedInstances) {
      for (const child of this.#nestedInstances) child.destroy()
      this.#nestedInstances.clear()
    }

    if (instancesRegistry.get(this.rootElement) === this) {
      instancesRegistry.delete(this.rootElement)
    }

    this.#emitter.destroy()
    clearTimeout(this.#resetVelocityTimeout)
    this.#ac.abort()
    this.dimensions.destroy()
    this.#cleanUpClassName()

    if (this.#rafId !== null) {
      cancelAnimationFrame(this.#rafId)
      this.#rafId = null
    }
  }

  on(event: 'scroll', callback: ScrollCallback): () => void
  on(event: 'virtual-scroll', callback: VirtualScrollCallback): () => void
  on(event: LenisEvent, callback: ScrollCallback | VirtualScrollCallback) {
    return this.#emitter.on(event, callback as (...args: unknown[]) => void)
  }

  off(event: 'scroll', callback: ScrollCallback): void
  off(event: 'virtual-scroll', callback: VirtualScrollCallback): void
  off(event: LenisEvent, callback: ScrollCallback | VirtualScrollCallback) {
    return this.#emitter.off(event, callback as (...args: unknown[]) => void)
  }

  #onEvent = (event: Event) => {
    const { type } = event
    if (type === 'scroll') {
      this.#onNativeScroll()
    } else if (type === 'scrollend') {
      if (
        !(event instanceof CustomEvent) &&
        (this.isScrolling === 'smooth' || this.isScrolling === false)
      ) {
        event.stopPropagation()
      }
    } else if (type === 'click') {
      const { anchors, stopInertiaOnNavigate } = this.options
      const result = resolveLinkClick(
        event as MouseEvent,
        Boolean(anchors),
        stopInertiaOnNavigate
      )
      if (typeof result === 'string') {
        this.scrollTo(result, typeof anchors === 'object' ? anchors : undefined)
      } else if (result) {
        this.#internalReset()
      }
    } else if (type === 'pointerdown') {
      if ((event as PointerEvent).button === 1) {
        this.#internalReset()
      }
    } else if (type === 'transitionend') {
      if (
        (event as TransitionEvent).propertyName?.includes('overflow') &&
        event.target === this.rootElement
      ) {
        this.#checkOverflow()
      }
    }
  }

  #dispatchScrollendEvent = () => {
    const { wrapper } = this.options
    wrapper.dispatchEvent(
      new CustomEvent('scrollend', {
        bubbles: wrapper === window,
        detail: { lenisScrollEnd: true },
      })
    )
  }

  get overflow() {
    const style = getComputedStyle(this.rootElement)
    return this.isHorizontal ? style.overflowX : style.overflowY
  }

  #checkOverflow() {
    const { overflow } = this
    this.#setStopped(overflow === 'hidden' || overflow === 'clip')
  }

  #setScroll(scroll: number) {
    this.options.wrapper.scrollTo({
      [this.isHorizontal ? 'left' : 'top']: scroll,
      behavior: 'instant',
    })
  }

  #onVirtualScroll = (data: VirtualScrollData) => {
    const { options } = this
    if (
      typeof options.virtualScroll === 'function' &&
      options.virtualScroll(data) === false
    ) {
      return
    }

    const { deltaX, deltaY, event } = data
    const scrollEvent = event as LenisScrollEvent

    this.#emitter.emit('virtual-scroll', { deltaX, deltaY, event })

    if (event.ctrlKey || scrollEvent.lenisStopPropagation) return

    const { type, cancelable } = event
    const isTouch = type.includes('touch')
    const isWheel = type.includes('wheel')

    if (isTouch && this.isIos) {
      if (type === 'touchstart') {
        this.#isDraggingSelection = isTouchOnSelectionHandle(
          event as TouchEvent
        )
      }
      if (this.#isDraggingSelection) {
        if (type === 'touchend') this.#isDraggingSelection = false
        return
      }
    }

    this.isTouching = type === 'touchstart' || type === 'touchmove'

    const isClickOrTap = deltaX === 0 && deltaY === 0

    if (
      options.syncTouch &&
      isTouch &&
      type === 'touchstart' &&
      isClickOrTap &&
      !this.isStopped &&
      !this.isLocked
    ) {
      this.#internalReset()
      return
    }

    if (isClickOrTap) return

    const isUnknownGesture =
      (options.gestureOrientation === 'vertical' && deltaY === 0) ||
      (options.gestureOrientation === 'horizontal' && deltaX === 0)

    const isSmoothNested = options.allowNestedScroll === 'smooth'
    if (isUnknownGesture && !isSmoothNested) return

    const gestureOrientation =
      Math.abs(deltaX) >= Math.abs(deltaY) ? 'horizontal' : 'vertical'

    if (
      this.#adopter &&
      gestureOrientation !== (this.isHorizontal ? 'horizontal' : 'vertical')
    ) {
      return
    }

    const root = this.rootElement
    const { prevent } = options
    let nestedNode: HTMLElement | undefined
    let prevented = false

    for (const node of event.composedPath()) {
      if (node === root) break
      if (!(node instanceof HTMLElement)) continue
      if (
        (typeof prevent === 'function' && prevent(node)) ||
        node.hasAttribute('data-lenis-prevent') ||
        node.hasAttribute(`data-lenis-prevent-${gestureOrientation}`) ||
        (isTouch && node.hasAttribute('data-lenis-prevent-touch')) ||
        (isWheel && node.hasAttribute('data-lenis-prevent-wheel'))
      ) {
        prevented = true
        break
      }
      if (
        !nestedNode &&
        options.allowNestedScroll &&
        hasNestedScroll(node, deltaX, deltaY)
      ) {
        nestedNode = node
        if (!isSmoothNested) break
      }
    }

    if (prevented) return
    if (nestedNode) {
      if (
        isSmoothNested &&
        ((isWheel && options.smoothWheel) || (isTouch && options.syncTouch)) &&
        !instancesRegistry.has(nestedNode) &&
        isNestedAdoptable(nestedNode)
      ) {
        this.#adoptNestedScroller(nestedNode, data)
      }
      return
    }

    if (isUnknownGesture) return

    const isSmooth =
      (options.syncTouch && isTouch) || (options.smoothWheel && isWheel)
    const isNativePan = !isSmooth && type === 'touchmove' && !cancelable

    if (this.isStopped || (this.isLocked && !isNativePan)) {
      if (cancelable) event.preventDefault()
      return
    }

    if (!isSmooth) {
      this.#setIsScrolling('native')
      this.#setIsLocked(false)
      this.#animate.stop()
      this.#settleNativeScrollLater()
      scrollEvent.lenisStopPropagation = true
      return
    }

    let delta = deltaY
    if (options.gestureOrientation === 'both') {
      delta = Math.abs(deltaY) > Math.abs(deltaX) ? deltaY : deltaX
    } else if (options.gestureOrientation === 'horizontal') {
      delta = deltaX
    }

    const { animatedScroll, limit } = this
    const edgeDelta = this.#adopter ? delta : deltaY
    if (
      !options.overscroll ||
      options.infinite ||
      (options.wrapper !== window &&
        limit > 0 &&
        ((animatedScroll > 0 && animatedScroll < limit) ||
          (animatedScroll === 0 && edgeDelta > 0) ||
          (animatedScroll === limit && edgeDelta < 0)))
    ) {
      scrollEvent.lenisStopPropagation = true
    }

    if (cancelable) event.preventDefault()

    const isSyncTouch = isTouch && options.syncTouch
    const hasTouchInertia = isTouch && type === 'touchend'

    if (hasTouchInertia) {
      delta =
        Math.sign(delta) *
        Math.abs(this.velocity) ** options.touchInertiaExponent
    }

    this.scrollTo(
      this.targetScroll + delta,
      isSyncTouch
        ? {
            programmatic: false,
            lerp: hasTouchInertia ? options.syncTouchLerp : 1,
          }
        : {
            programmatic: false,
            lerp: options.lerp,
            duration: options.duration,
            easing: options.easing,
          }
    )
  }

  resize() {
    this.#sweepNestedInstances()
    this.dimensions.resize()
    this.animatedScroll = this.targetScroll = this.actualScroll
    this.#emit()
  }

  #emit() {
    this.#emitter.emit('scroll', this)
  }

  #onNativeScroll() {
    clearTimeout(this.#resetVelocityTimeout)

    if (this.#preventNextNativeScroll) {
      this.#preventNextNativeScroll = false
      return
    }

    if (this.isScrolling === false || this.isScrolling === 'native') {
      const lastScroll = this.animatedScroll
      this.animatedScroll = this.targetScroll = this.actualScroll
      this.lastVelocity = this.velocity
      this.velocity = this.animatedScroll - lastScroll
      this.direction = Math.sign(this.velocity) as Lenis['direction']

      if (!this.isStopped) {
        this.#setIsScrolling('native')
      }

      this.#emit()
      this.#settleNativeScrollLater()
    }
  }

  #settleNativeScrollLater() {
    clearTimeout(this.#resetVelocityTimeout)

    this.#resetVelocityTimeout = setTimeout(() => {
      if (this.isScrolling === 'smooth') return
      if (this.isScrolling === false && this.velocity === 0) return

      this.lastVelocity = this.velocity
      this.velocity = 0
      this.#setIsScrolling(false)
      this.#emit()
    }, 400)
  }

  #internalReset() {
    this.#setIsLocked(false)
    this.#setIsScrolling(false)
    this.animatedScroll = this.targetScroll = this.actualScroll
    this.lastVelocity = this.velocity = 0
    this.#animate.stop()
  }

  reset() {
    this.#internalReset()
    this.#emit()
  }

  start() {
    if (!this.isStopped) return
    if (this.options.autoToggle) {
      this.rootElement.style.removeProperty('overflow')
      return
    }
    this.#setStopped(false)
  }

  stop() {
    if (this.isStopped) return
    if (this.options.autoToggle) {
      this.rootElement.style.setProperty('overflow', 'clip')
      return
    }
    this.#setStopped(true)
  }

  #setStopped(value: boolean) {
    if (this.isStopped === value) return
    this.#internalReset()
    this.#isStopped = value
    this.#updateClassName()
    this.#emit()
  }

  lock() {
    this.#isManuallyLocked = true
    this.#updateClassName()
  }

  unlock() {
    this.#isManuallyLocked = false
    this.#isLocked = false
    this.#updateClassName()
  }

  raf = (time: number) => {
    const lastTime = this.time || time
    this.time = time

    this.#animate.advance((time - lastTime) * 0.001)

    const nested = this.#nestedInstances
    if (nested && nested.size > 0) {
      for (const child of nested) {
        child.time = lastTime
        child.raf(time)
      }
      if (++this.#nestedSweepFrame >= 60) {
        this.#nestedSweepFrame = 0
        this.#sweepNestedInstances()
      }
    }

    if (this.options.autoRaf) {
      this.#rafId = this.#isAnimating() ? requestAnimationFrame(this.raf) : null
    }
  }

  #isAnimating(): boolean {
    if (this.#animate.isRunning) return true
    if (this.#nestedInstances) {
      for (const child of this.#nestedInstances) {
        if (child.#isAnimating()) return true
      }
    }
    return false
  }

  #startRaf(): void {
    if (this.#adopter) return this.#adopter.#startRaf()
    if (!this.options.autoRaf || this.#rafId !== null) return

    this.#rafId = requestAnimationFrame((time) => {
      this.time = time - 1000 / 60
      this.raf(time)
    })
  }

  scrollTo(
    _target: number | string | Element,
    {
      offset = 0,
      immediate = false,
      lock = false,
      programmatic = true,
      lerp = programmatic ? this.options.lerp : undefined,
      duration = programmatic ? this.options.duration : undefined,
      easing = programmatic ? this.options.easing : undefined,
      onStart,
      onComplete,
      force = false,
      userData,
    }: ScrollToOptions = {}
  ) {
    if (this.prefersReducedMotion) {
      if (programmatic) {
        immediate = true
      } else {
        lerp = 1
        duration = undefined
        easing = undefined
      }
    }

    if ((this.isStopped || this.#isLocked) && !force) return

    const { options, limit } = this
    let target = resolveScrollTarget(
      _target,
      offset,
      limit,
      this.animatedScroll,
      this.isHorizontal,
      options.wrapper === window,
      this.rootElement
    )

    if (target === undefined) return

    if (options.infinite) {
      if (programmatic) {
        this.targetScroll = this.animatedScroll = this.scroll
        const distance = target - this.animatedScroll
        if (distance > limit / 2) target -= limit
        else if (distance < -limit / 2) target += limit
      }
    } else {
      target = clamp(0, target, limit)
    }

    if (target === this.targetScroll) {
      onStart?.(this)
      onComplete?.(this)
      return
    }

    this.userData = userData ?? {}

    const complete = () => {
      this.#internalReset()
      this.#preventNextNativeScrollEvent()
      this.#emit()
      onComplete?.(this)
      this.userData = {}
      requestAnimationFrame(this.#dispatchScrollendEvent)
    }

    if (immediate) {
      this.animatedScroll = this.targetScroll = target
      this.#setScroll(this.scroll)
      complete()
      return
    }

    if (!programmatic) {
      this.targetScroll = target
    }

    ;[duration, easing] = normalizeTiming(duration, easing)

    this.#animate.fromTo(this.animatedScroll, target, {
      duration,
      easing,
      lerp,
      onStart: () => {
        if (lock) this.#setIsLocked(true)
        this.#setIsScrolling('smooth')
        onStart?.(this)
      },
      onUpdate: (value: number, completed: boolean) => {
        this.#setIsScrolling('smooth')
        this.lastVelocity = this.velocity
        this.velocity = value - this.animatedScroll
        this.direction = Math.sign(this.velocity) as Lenis['direction']
        this.animatedScroll = value
        this.#setScroll(this.scroll)

        if (programmatic) this.targetScroll = value

        if (completed) {
          complete()
        } else {
          this.#emit()
        }
      },
    })

    this.#startRaf()
  }

  #preventNextNativeScrollEvent() {
    this.#preventNextNativeScroll = true
    requestAnimationFrame(() => {
      this.#preventNextNativeScroll = false
    })
  }

  #sweepNestedInstances() {
    const nested = this.#nestedInstances
    if (!nested) return
    for (const child of nested) {
      if (!child.rootElement.isConnected) {
        nested.delete(child)
        child.destroy()
      }
    }
  }

  #adoptNestedScroller(element: HTMLElement, data: VirtualScrollData) {
    const orientation = getNestedOrientation(element)
    const isPageHorizontal = window.lenis?.horizontal

    const child = new Lenis({
      ...this.options,
      wrapper: element,
      content: element.firstElementChild ?? element,
      eventsTarget: element,
      orientation,
      gestureOrientation: orientation,
      virtualScroll: undefined,
      infinite: false,
      anchors: false,
      autoToggle: false,
      stopInertiaOnNavigate: false,
      autoRaf: false,
    })
    child.#adopter = this

    if (window.lenis) window.lenis.horizontal = isPageHorizontal
    ;(this.#nestedInstances ??= new Set()).add(child)

    if (data.event.type.includes('touch')) {
      Object.assign(child.#vs.touchStart, this.#vs.touchStart)
      Object.assign(child.#vs.lastDelta, this.#vs.lastDelta)
    }

    child.#onVirtualScroll(data)
  }

  get rootElement() {
    return (
      this.options.wrapper === window
        ? document.documentElement
        : this.options.wrapper
    ) as HTMLElement
  }

  get limit() {
    if (this.options.naiveDimensions) {
      const root = this.rootElement
      return this.isHorizontal
        ? root.scrollWidth - root.clientWidth
        : root.scrollHeight - root.clientHeight
    }
    return this.dimensions.limit[this.isHorizontal ? 'x' : 'y']
  }

  get isHorizontal() {
    return this.options.orientation === 'horizontal'
  }

  get actualScroll() {
    const wrapper = this.options.wrapper as Window | HTMLElement
    return this.isHorizontal
      ? ((wrapper as Window).scrollX ?? (wrapper as HTMLElement).scrollLeft)
      : ((wrapper as Window).scrollY ?? (wrapper as HTMLElement).scrollTop)
  }

  get scroll() {
    return this.options.infinite
      ? modulo(this.animatedScroll, this.limit)
      : this.animatedScroll
  }

  get progress() {
    return this.limit === 0 ? 1 : this.scroll / this.limit
  }

  get isScrolling() {
    return this.#isScrolling
  }

  #setIsScrolling(value: Scrolling) {
    if (this.#isScrolling !== value) {
      this.#isScrolling = value
      this.#updateClassName()
    }
  }

  get isStopped() {
    return this.#isStopped
  }

  get isLocked() {
    return this.#isLocked || this.#isManuallyLocked
  }

  #setIsLocked(value: boolean) {
    if (this.#isLocked !== value) {
      this.#isLocked = value
      this.#updateClassName()
    }
  }

  get isSmooth() {
    return this.isScrolling === 'smooth'
  }

  get prefersReducedMotion() {
    return this.options.respectReducedMotion && getReducedMotionQuery().matches
  }

  get className() {
    let className = 'lenis'
    if (this.options.autoToggle) className += ' lenis-autoToggle'
    if (this.isStopped) className += ' lenis-stopped'
    if (this.isLocked) className += ' lenis-locked'
    if (this.isScrolling) className += ' lenis-scrolling'
    if (this.isScrolling === 'smooth') className += ' lenis-smooth'
    return className
  }

  #updateClassName() {
    const { classList } = this.rootElement
    classList.add('lenis')
    classList.toggle('lenis-autoToggle', this.options.autoToggle)
    classList.toggle('lenis-stopped', this.isStopped)
    classList.toggle('lenis-locked', this.isLocked)
    classList.toggle('lenis-scrolling', Boolean(this.isScrolling))
    classList.toggle('lenis-smooth', this.isScrolling === 'smooth')
  }

  #cleanUpClassName() {
    this.rootElement.classList.remove('lenis', ...MODIFIER_CLASSES)
  }
}

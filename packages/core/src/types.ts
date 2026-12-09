import type { Lenis } from './lenis'

export type OnUpdateCallback = (value: number, completed: boolean) => void
export type OnStartCallback = () => void

export type FromToOptions = {
  /**
   * Linear interpolation (lerp) intensity (between 0 and 1)
   * @default 0.1
   */
  lerp?: number
  /**
   * The duration of the scroll animation (in s)
   * @default 1
   */
  duration?: number
  /**
   * The easing function to use for the scroll animation
   * @default (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t))
   */
  easing?: EasingFunction
  /**
   * Called when the scroll starts
   */
  onStart?: OnStartCallback
  /**
   * Called when the scroll progress changes
   */
  onUpdate?: OnUpdateCallback
}

export type UserData = Record<string, unknown>

export type Scrolling = boolean | 'native' | 'smooth'

export type LenisEvent = 'scroll' | 'virtual-scroll'
export type ScrollCallback = (lenis: Lenis) => void
export type VirtualScrollCallback = (data: VirtualScrollData) => void

export type VirtualScrollData = {
  deltaX: number
  deltaY: number
  event: WheelEvent | TouchEvent
}

export type Orientation = 'vertical' | 'horizontal'
export type GestureOrientation = 'vertical' | 'horizontal' | 'both'
export type EasingFunction = (time: number) => number

export type ScrollToOptions = {
  /**
   * The offset to apply to the target value
   * @default 0
   */
  offset?: number
  /**
   * Skip the animation and jump to the target value immediately
   * @default false
   */
  immediate?: boolean
  /**
   * Lock the scroll to the target value: the user can't scroll until it is
   * reached
   *
   * It can't stop a native touch scroll that is already under way (touch
   * without `syncTouch`): the finger then wins, the scroll is cancelled and
   * `onComplete` is not called. Use `syncTouch` for a lock that always holds
   * @default false
   */
  lock?: boolean
  /**
   * The duration of the scroll animation (in s)
   */
  duration?: number
  /**
   * The easing function to use for the scroll animation
   * @default (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t))
   */
  easing?: EasingFunction
  /**
   * Linear interpolation (lerp) intensity (between 0 and 1)
   * @default 0.1
   */
  lerp?: number
  /**
   * Called when the scroll starts
   */
  onStart?: (lenis: Lenis) => void
  /**
   * Called when the scroll completes
   */
  onComplete?: (lenis: Lenis) => void
  /**
   * Scroll even if stopped
   * @default false
   */
  force?: boolean
  /**
   * Scroll initiated from outside of the lenis instance
   * @default false
   */
  programmatic?: boolean
  /**
   * User data that will be forwarded through the scroll event
   */
  userData?: UserData
}

export type LenisOptions = {
  /**
   * The element that will be used as the scroll container
   * @default window
   */
  wrapper?: Window | HTMLElement | Element
  /**
   * The element that contains the content that will be scrolled, usually `wrapper`'s direct child
   * @default document.documentElement
   */
  content?: HTMLElement | Element
  /**
   * The element that will listen to `wheel` and `touch` events
   * @default window
   */
  eventsTarget?: Window | HTMLElement | Element
  /**
   * Smooth the scroll initiated by `wheel` events
   * @default true
   */
  smoothWheel?: boolean
  /**
   * Drive touch scrolling with the platform's own physics while allowing
   * scroll sync. The page follows the finger 1:1 and keeps going on release
   * like iOS (`UIScrollView`) or, on Android, like Android's fling. A pull
   * down from the top of the page is left to the browser (pull to refresh,
   * rubber band), see `overscroll`; at the bottom the page stops
   * @default false
   */
  syncTouch?: boolean
  /**
   * Linear interpolation (lerp) intensity (between 0 and 1) of the previous
   * `syncTouch` inertia. Setting it brings that inertia back instead of the
   * native physics (it was `0.075`)
   * @deprecated the release follows the platform's physics
   */
  syncTouchLerp?: number
  /**
   * The strength of the previous `syncTouch` inertia. Setting it brings that
   * inertia back instead of the native physics (it was `1.7`)
   * @deprecated the release follows the platform's physics
   */
  touchInertiaExponent?: number
  /**
   * Scroll duration in seconds
   */
  duration?: number
  /**
   * Scroll easing function
   * @default (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t))
   */
  easing?: EasingFunction
  /**
   * Linear interpolation (lerp) intensity (between 0 and 1)
   * @default 0.1
   */
  lerp?: number
  /**
   * Enable infinite scrolling
   * @default false
   */
  infinite?: boolean
  /**
   * The orientation of the scrolling. Can be `vertical` or `horizontal`
   * @default vertical
   */
  orientation?: Orientation
  /**
   * The orientation of the gestures. Can be `vertical`, `horizontal` or `both`
   * @default vertical
   */
  gestureOrientation?: GestureOrientation
  /**
   * The multiplier to use for touch events
   * @default 1
   */
  touchMultiplier?: number
  /**
   * The multiplier to use for mouse wheel events
   * @default 1
   */
  wheelMultiplier?: number
  /**
   * Resize instance automatically
   * @default true
   */
  autoResize?: boolean
  /**
   * Manually prevent scroll to be smoothed based on elements traversed by events
   */
  prevent?: (node: HTMLElement) => boolean
  /**
   * Manually modify the events before they get consumed
   */
  virtualScroll?: (data: VirtualScrollData) => boolean
  /**
   * Wether or not to enable overscroll on a nested Lenis instance, similar to CSS overscroll-behavior (https://developer.mozilla.org/en-US/docs/Web/CSS/overscroll-behavior)
   *
   * With `syncTouch`, a touch that starts at the top of the page and pulls
   * down, or at either end of a horizontal page and pulls past it, is left to
   * the browser (pull to refresh, iOS rubber band, swipe navigation). `false`
   * keeps it in Lenis. A pull past the bottom is always Lenis's
   * @default true
   */
  overscroll?: boolean
  /**
   * If `true`, Lenis will automatically run `requestAnimationFrame` loop
   * @default false
   */
  autoRaf?: boolean
  /**
   * If `true`, Lenis will handle anchor links automatically
   * @default false
   */
  anchors?: boolean | ScrollToOptions
  /**
   * If `true`, Lenis will automatically start/stop based on wrapper's overflow property
   * @default false
   */
  autoToggle?: boolean
  /**
   * How nested scrollable elements are handled.
   * - `false`: nested scrollable elements are not detected
   * - `true`: nested scrollable elements scroll natively
   * - `'smooth'`: the first wheel (or touch, with `syncTouch`) on a nested
   *   scrollable element mounts its own Lenis instance on it, with this
   *   instance's config, so it scrolls smoothly too. Retrieve it with `Lenis.get(element)`
   * @default false
   */
  allowNestedScroll?: boolean | 'smooth'
  /**
   * @deprecated use `naiveDimensions` instead
   */
  __experimental__naiveDimensions?: boolean
  /**
   * If `true`, Lenis will use naive dimensions calculation, be careful this has a performance impact
   * @default false
   */
  naiveDimensions?: boolean
  /**
   * If `true`, Lenis will stop inertia when an internal link is clicked
   * @default false
   */
  stopInertiaOnNavigate?: boolean
  /**
   * If `true`, Lenis will honor the user's `prefers-reduced-motion` setting: smoothing is disabled (`lerp` forced to `1` so scroll tracks the input device 1:1) and programmatic scrolls become instant, while scroll keeps running on the main thread
   * @default true
   */
  respectReducedMotion?: boolean
}

declare global {
  interface Window {
    lenisVersion: string
    lenis: {
      version?: string
      horizontal?: boolean
      snap?: boolean
      touch?: boolean
    }
  }
}

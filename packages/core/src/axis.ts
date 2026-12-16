import { Animate } from './animate'
import { modulo } from './maths'
import type { ScrollingBox } from './scrolling-box'
import type { ScrollToOptions } from './types'

/**
 * What is written to scroll the window to its top. On iOS before 27, Safari
 * does not move the page for a write of 0 that starts closer to the top than
 * its top inset (47px on an iPhone 16e): the page reads 0 and the screen stays
 * where the frame before left it, until the next scroll. That is where a glide
 * cut by the top of the page ends. A position past the top is clamped to 0 by
 * every browser, and that write does land.
 */
const PAST_TOP = -1

// the window's, whichever instance wrote
let wroteTop = false

/** Whether the last write to the window's vertical scroll was its top. */
export function hasWrittenTop() {
  return wroteTop
}

/**
 * The `top` to write to `wrapper` for the scroll value `value`, or `undefined`
 * when there is nothing to write: the top is written once, since a second
 * write on top of the first can leave iOS 27 resting on PAST_TOP. `scrollY`
 * runs a frame behind on older iOS, so it is only trusted to say the page is
 * there when the last write was the top too.
 */
export function writtenTop(wrapper: Window | Element, value: number) {
  if (wrapper !== window) return value

  if (value >= 1) {
    wroteTop = false
    return value
  }

  if (wroteTop && window.scrollY <= 0) return undefined
  wroteTop = true
  return PAST_TOP
}

/**
 * What an axis needs from its owner: `Lenis`, or any host with the same three
 * members (`lenis/sync` drives one axis from a fixed wrapper).
 */
export interface AxisHost {
  options: { wrapper: Window | HTMLElement | Element; infinite: boolean }
  scrollingBox: ScrollingBox
  scrollTo(target: { x?: number; y?: number }, options?: object): unknown
}

/**
 * A single scroll axis (`x` or `y`). `Lenis` owns one per direction; in single-axis
 * mode only the active one is used, with `orientation: 'both'` both are live.
 *
 * Holds the per-axis scroll state and the animation that drives it. It does not
 * touch gestures, events, class names or the options — that stays on `Lenis`.
 */
export class Axis {
  /**
   * Raw animated (interpolated) scroll value, unwrapped in infinite mode.
   * Public consumers read {@link scroll} instead.
   */
  rawScroll = 0
  /**
   * Raw target the animation is moving toward, in the same unwrapped space as
   * `rawScroll` (accumulates past `maxScroll` in infinite mode). Public
   * consumers read {@link targetScroll} instead.
   */
  rawTargetScroll = 0
  /**
   * Previous update's `rawScroll` — the history slot behind the derived
   * {@link velocity}. Update sites rotate it before writing `rawScroll`;
   * teleport writes (reset, immediate scrollTo, infinite rebase) sync it
   * instead, so a jump never registers as motion.
   */
  rawLastScroll = 0

  /** @internal the animation driving this axis */
  readonly animate = new Animate()

  constructor(
    /** Which axis this represents */
    readonly axis: 'x' | 'y',
    private readonly lenis: AxisHost
  ) {}

  /** @internal */
  destroy() {
    this.animate.stop()
  }

  /**
   * Reset all scroll state to the browser's current scroll position and stop the animation.
   */
  reset() {
    this.rawScroll =
      this.rawTargetScroll =
      this.rawLastScroll =
        this.actualScroll
    this.animate.stop()
  }

  /**
   * Advance the animation by `deltaTime` (in seconds). Returns `true` if the
   * animation was running this frame (i.e. `rawScroll` may have changed and
   * the DOM needs to reflect it).
   */
  advance(deltaTime: number) {
    const wasRunning = this.animate.isRunning
    this.animate.advance(deltaTime)
    return wasRunning
  }

  /**
   * Scroll this axis to a numeric target. Routes through `lenis.scrollTo` so
   * the call gets the same single-fire orchestration (`onStart` / `onComplete`,
   * `userData`, `lock`) as any other `scrollTo`.
   */
  scrollTo(target: number, options?: ScrollToOptions) {
    return this.lenis.scrollTo(
      this.axis === 'x' ? { x: target } : { y: target },
      options
    )
  }

  /** Write a scroll value to the wrapper for this axis (bypasses `scroll-behavior`). */
  setScroll(value: number) {
    const { wrapper } = this.lenis.options

    if (this.axis === 'x') {
      wrapper.scrollTo({ left: value, behavior: 'instant' })
      return
    }

    const top = writtenTop(wrapper, value)
    if (top !== undefined) wrapper.scrollTo({ top, behavior: 'instant' })
  }

  /**
   * The scroll value the browser currently reports for this axis.
   *
   * It has to be read this way because of the DOCTYPE declaration: `window` exposes
   * `scrollX`/`scrollY`, scroll-container elements expose `scrollLeft`/`scrollTop`.
   */
  get actualScroll() {
    const wrapper = this.lenis.options.wrapper as Window | HTMLElement

    if (this.axis === 'x') {
      return (wrapper as Window).scrollX ?? (wrapper as HTMLElement).scrollLeft
    }

    const scroll =
      (wrapper as Window).scrollY ?? (wrapper as HTMLElement).scrollTop

    // iOS reads PAST_TOP back for a frame or two before it settles on 0
    return wrapper === window && scroll < 0 && scroll >= PAST_TOP ? 0 : scroll
  }

  /**
   * The current scroll value (wrapped to `maxScroll` when `infinite`). Stays full-float —
   * the browser quantizes the DOM write per device pixel ratio at `scrollTo` time, so
   * downstream consumers (transforms, WebGL, etc.) get the full-precision value.
   */
  get scroll() {
    return this.lenis.options.infinite
      ? modulo(this.rawScroll, this.maxScroll)
      : this.rawScroll
  }

  /**
   * The scroll value this axis is heading to rest at — `rawTargetScroll`
   * wrapped to `maxScroll` when `infinite`, mirroring {@link scroll}. The raw
   * value can sit outside `[0, maxScroll]` in infinite mode, so consumers
   * comparing against document positions (e.g. snap) read this.
   */
  get targetScroll() {
    return this.lenis.options.infinite
      ? modulo(this.rawTargetScroll, this.maxScroll)
      : this.rawTargetScroll
  }

  /**
   * Scroll delta since the last update — derived:
   * `rawScroll - rawLastScroll`. Raw space, so it stays seam-free in
   * infinite mode; zero at rest and after teleports.
   */
  get velocity() {
    return this.rawScroll - this.rawLastScroll
  }

  /**
   * Scroll direction: `1` forward, `-1` backward, `0` idle. Derived from
   * actual motion (the {@link velocity} sign), so it only flips once the
   * scroll really reverses — not the frame an opposing gesture retargets it.
   */
  get direction(): 1 | -1 | 0 {
    return Math.sign(this.velocity) as 1 | -1 | 0
  }

  /** The maximum scroll value for this axis. */
  get maxScroll() {
    return this.lenis.scrollingBox.maxScroll[this.axis]
  }

  /**
   * Whether this axis can currently scroll: the wrapper is a scroll container
   * with overflowing content on this axis (delegates to `ScrollingBox`).
   */
  get isScrollable() {
    return this.lenis.scrollingBox.isScrollable[this.axis]
  }

  /** Scroll progress relative to `maxScroll`, `0..1`. */
  get progress() {
    // avoid progress being NaN
    return this.maxScroll === 0 ? 0 : this.scroll / this.maxScroll
  }
}

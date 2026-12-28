import type Lenis from 'lenis'
import type { GestureData } from 'lenis'
import { debounce } from '../../utils/debounce'
import type { SnapElementOptions } from './element'
import { SnapElement } from './element'
import { Emitter } from '../../utils/emitter'
import type {
  OnSnapCallback,
  SnapAlign,
  SnapEvent,
  SnapItem,
  SnapOptions,
  SnapTargetOptions,
  SnapThreshold,
} from './types'
import type { UID } from './uid'
import { uid } from './uid'

// TODO:
// - fix wheel scrolling after limits (see console scroll to)

type RequiredPick<T, F extends keyof T> = Omit<T, F> & Required<Pick<T, F>>

const RELEASE_EVENTS = new Set(['touchend', 'pointerup', 'pointercancel'])

/** Wheel ticks and key presses: input that comes in steps, with no release. */
const isSteppedGesture = (e: GestureData) =>
  e.type === 'wheel' || e.type === 'keyboard'

const DEFAULT_DISTANCE_THRESHOLD: SnapThreshold = '50%'

/**
 * The per-target options set on `options` — undefined keys left out so they
 * don't leak into event payloads.
 */
function targetOptions({
  lock,
  direction,
  onSnap,
  lerp,
  duration,
  easing,
}: SnapTargetOptions): SnapTargetOptions {
  const out: SnapTargetOptions = {}
  if (lock !== undefined) out.lock = lock
  if (direction !== undefined) out.direction = direction
  if (onSnap) out.onSnap = onSnap
  if (lerp !== undefined) out.lerp = lerp
  if (duration !== undefined) out.duration = duration
  if (easing) out.easing = easing
  return out
}

/** A target's one-way `direction` per axis; `undefined` ⇒ reachable both ways. */
function directionOf({ direction }: SnapItem) {
  return typeof direction === 'object'
    ? direction
    : { x: direction, y: direction }
}

/**
 * Snap class. Every snap target is a 2D point `{ x?, y? }` — `undefined`
 * coordinates are left untouched when scrolling, so the same shape covers 1D
 * (`orientation: 'vertical' | 'horizontal'`) and 2D (`orientation: 'both'`).
 *
 * Detection is axis-agnostic: each gesture predicts the next 2D scroll
 * position and snaps to the closest target by Euclidean distance, no matter
 * whether the gesture was horizontal or vertical.
 *
 * @example
 * const snap = new Snap(lenis, { distanceThreshold: Infinity })
 *
 * // 1D: single coordinate, picked on the active axis
 * snap.add(500)
 *
 * // 2D: explicit point
 * snap.add({ x: 500, y: 800 })
 *
 * // Element-driven: one point per align entry, on the active axis
 * snap.add(section, { align: ['start', 'end'] })
 *
 * // Per axis (2D)
 * snap.add(cell, { align: { x: 'start', y: 'center' } })
 */
export class Snap {
  options: RequiredPick<SnapOptions, 'debounce' | 'mode'>
  elements = new Map<UID, SnapElement>()
  snaps = new Map<UID, SnapItem>()
  isStopped = false
  private readonly emitter = new Emitter()
  onSnapDebounced: ((e: GestureData) => void) & { cancel: () => void }
  currentSnapIndex?: number
  /** Where the running snap lands, `undefined` when none runs. */
  private destination?: { x?: number; y?: number }
  /**
   * CSS `scroll-padding` of the wrapper, resolved to px. Insets the snapport
   * when aligning elements. Cached — recomputed on `resize()`.
   */
  private padding = { top: 0, right: 0, bottom: 0, left: 0 }

  /**
   * Wrapper dimensions. Reads directly from the parent Lenis instance which
   * keeps these in sync with a ResizeObserver on the wrapper element — so a
   * non-window wrapper (e.g. a scrollable div) reports its own client size,
   * not the window's.
   */
  get viewport(): { width: number; height: number } {
    return {
      width: this.lenis.scrollingBox.width!,
      height: this.lenis.scrollingBox.height!,
    }
  }

  constructor(
    private lenis: Lenis,
    {
      mode = 'directional',
      lerp,
      lock,
      easing,
      duration,
      distanceThreshold = DEFAULT_DISTANCE_THRESHOLD,
      debounce: debounceDelay = 300,
    }: SnapOptions = {}
  ) {
    if (!window.lenis) {
      window.lenis = {}
    }

    window.lenis.snap = true

    this.options = {
      mode,
      lerp,
      easing,
      duration,
      lock,
      distanceThreshold,
      debounce: debounceDelay,
    }

    this.onSnapDebounced = debounce(
      this.onSnap as (...args: unknown[]) => void,
      this.options.debounce
    )

    this.updatePadding()

    this.lenis.on('gesture', this.onGesture)
  }

  /**
   * Read the wrapper's CSS `scroll-padding` and resolve it to px. Percentages
   * resolve against the matching viewport dimension; `auto` → 0.
   */
  private updatePadding() {
    const style = getComputedStyle(this.lenis.rootElement)
    const resolve = (value: string, base: number) =>
      value.endsWith('%')
        ? (Number.parseFloat(value) / 100) * base
        : Number.parseFloat(value) || 0
    this.padding = {
      top: resolve(style.scrollPaddingTop, this.viewport.height),
      right: resolve(style.scrollPaddingRight, this.viewport.width),
      bottom: resolve(style.scrollPaddingBottom, this.viewport.height),
      left: resolve(style.scrollPaddingLeft, this.viewport.width),
    }
  }

  destroy() {
    // Debounced handlers may already be queued — isStopped makes them no-ops.
    this.isStopped = true
    this.lenis.off('gesture', this.onGesture)
    this.elements.forEach((element) => {
      element.destroy()
    })
    this.emitter.destroy()
  }

  /**
   * Subscribe to a snap: `'start'` when the scroll starts moving toward a
   * target, `'complete'` when it lands. The callback receives the target
   * (`{ index, x?, y?, lock? }`). Returns an unsubscribe function.
   *
   * @example
   * const off = snap.on('complete', ({ index }) => setActive(index))
   */
  on(event: SnapEvent, callback: OnSnapCallback): () => void {
    return this.emitter.on(event, callback as (...args: unknown[]) => void)
  }

  off(event: SnapEvent, callback: OnSnapCallback): void {
    this.emitter.off(event, callback as (...args: unknown[]) => void)
  }

  start() {
    this.isStopped = false
  }

  stop() {
    this.isStopped = true
  }

  /**
   * Add a snap target: a raw point, an element, or a list of elements.
   * Returns a function that removes what was added.
   *
   * Points: a number anchors on the active axis (vertical unless the parent
   * Lenis is horizontal); an object `{ x?, y? }` sets each axis explicitly.
   *
   * Every form takes the per-target options: `onSnap` fires when the scroll
   * lands on the target, `lock` makes it grab, `direction` (`1` / `-1`) makes
   * it one-way — only picked when the scroll has to travel that way to reach
   * it — and `lerp` / `duration` / `easing` override the instance's animation
   * for that target.
   *
   * Elements: each produces one target per `align` entry, derived from its
   * rect on the active axis — a value (`'center'`), a list (`['start', 'end']`
   * snaps to both edges), or `{ x, y }` to align each axis on its own (an
   * omitted axis is `'none'`). In `orientation: 'both'` a value or list
   * applies to both axes and the x and y lists combine, every x with every y.
   *
   * @example
   * snap.add(500)                          // { y: 500 } (or { x: 500 } if horizontal)
   * snap.add({ x: 500, y: 800 })           // 2D point
   * snap.add(500, { onSnap })              // with callback
   * snap.add(section, { align: 'center' })
   * snap.add(document.querySelectorAll('.section'), { align: 'start' })
   * snap.add(section, { align: ['start', 'end'] })  // two points
   * snap.add(cell, { align: { x: 'start', y: 'center' } })
   * snap.add(section, { align: 'center', duration: 2 })  // slower than the instance
   * snap.add(tall, { align: 'end', direction: -1 })      // only when scrolling back up onto it
   */
  add(
    point: number | Pick<SnapItem, 'x' | 'y'>,
    options?: SnapTargetOptions
  ): () => void
  add(element: HTMLElement, options?: SnapElementOptions): () => void
  add(elements: Iterable<HTMLElement>, options?: SnapElementOptions): () => void
  add(
    target:
      | number
      | Pick<SnapItem, 'x' | 'y'>
      | HTMLElement
      | Iterable<HTMLElement>,
    options: SnapElementOptions = {}
  ): () => void {
    const id = uid()

    // `nodeType` tells a single element apart from a list (NodeList/array):
    // some elements (form, select) are iterable too.
    if (typeof target === 'object' && 'nodeType' in target) {
      this.elements.set(
        id,
        new SnapElement(target, options, this.lenis.rootElement)
      )
      return () => {
        this.elements.get(id)?.destroy()
        this.elements.delete(id)
      }
    }

    if (typeof target === 'object' && Symbol.iterator in target) {
      const removers = Array.from(target, (el) => this.add(el, options))
      return () => removers.forEach((remove) => remove())
    }

    const point =
      typeof target === 'number'
        ? this.lenis.options.orientation === 'horizontal'
          ? { x: target }
          : { y: target }
        : target
    this.snaps.set(id, { ...point, ...targetOptions(options) })
    return () => this.snaps.delete(id)
  }

  /**
   * Compute every 2D snap target. Elements contribute one point per `align`
   * entry; raw `snap.add` items pass through as-is.
   * Identical points are deduped so the cursor / proximity math sees a clean
   * sequence even when many elements share the same column/row.
   */
  private computeSnaps = (): SnapItem[] => {
    // Only the axes the parent Lenis scrolls on are read: a vertical Lenis
    // ignores x aligns, a horizontal one y aligns, `'both'` reads both.
    const { orientation } = this.lenis.options
    const readX = orientation === 'horizontal' || orientation === 'both'
    const readY = orientation !== 'horizontal'

    const collected: SnapItem[] = []

    for (const snap of this.snaps.values()) {
      collected.push(snap)
    }

    this.elements.forEach(({ element, rect, align, options }) => {
      const extra = targetOptions(options)

      // CSS `scroll-margin` outsets the element's snap area. Read fresh here
      // (not cached on the element) so style changes are picked up; margins
      // are px-only per spec, so no percentage resolution is needed.
      const style = getComputedStyle(element)
      const margin = {
        top: Number.parseFloat(style.scrollMarginTop) || 0,
        right: Number.parseFloat(style.scrollMarginRight) || 0,
        bottom: Number.parseFloat(style.scrollMarginBottom) || 0,
        left: Number.parseFloat(style.scrollMarginLeft) || 0,
      }

      // Snap area (margin-outset rect) aligned against the snapport
      // (padding-inset viewport) — mirrors CSS scroll snap positioning.
      const resolve = (
        align: SnapAlign,
        areaStart: number,
        areaEnd: number,
        portStart: number,
        portEnd: number
      ) => {
        if (align === 'start') return areaStart - portStart
        if (align === 'center')
          return (areaStart + areaEnd) / 2 - (portStart + portEnd) / 2
        return areaEnd - portEnd
      }
      const resolveX = (xAlign: SnapAlign) =>
        resolve(
          xAlign,
          rect.left - margin.left,
          rect.right + margin.right,
          this.padding.left,
          this.viewport.width - this.padding.right
        )
      const resolveY = (yAlign: SnapAlign) =>
        resolve(
          yAlign,
          rect.top - margin.top,
          rect.bottom + margin.bottom,
          this.padding.top,
          this.viewport.height - this.padding.bottom
        )

      // Every [x, y] align pair is one target. An axis aligned 'none' (or not
      // read) stays undefined — untouched when scrolling; no axis ⇒ no target.
      for (const [xAlign, yAlign] of align) {
        const item: SnapItem = {}
        if (readX && xAlign !== 'none') item.x = Math.ceil(resolveX(xAlign))
        if (readY && yAlign !== 'none') item.y = Math.ceil(resolveY(yAlign))
        if (item.x === undefined && item.y === undefined) continue
        collected.push(Object.assign(item, extra))
      }
    })

    // A stopped axis (`overflow: hidden` ⇒ not scrollable) is dropped from every
    // target: pickers treat it as untouched (delta 0) and `goTo` never drives
    // it. The dedupe below then collapses the points that only differed on it.
    const stopX = !this.lenis.x.isScrollable
    const stopY = !this.lenis.y.isScrollable
    if (stopX || stopY) {
      collected.forEach((item, i) => {
        collected[i] = {
          ...item,
          x: stopX ? undefined : item.x,
          y: stopY ? undefined : item.y,
        }
      })
    }

    // Sort by (x, y) lexicographically — gives `next/previous` a stable order
    // and lets us dedupe consecutive identical points.
    collected.sort((a, b) => {
      const ax = a.x ?? Number.NEGATIVE_INFINITY
      const bx = b.x ?? Number.NEGATIVE_INFINITY
      if (ax !== bx) return ax - bx
      const ay = a.y ?? Number.NEGATIVE_INFINITY
      const by = b.y ?? Number.NEGATIVE_INFINITY
      return ay - by
    })

    const snaps: SnapItem[] = []
    for (const item of collected) {
      const last = snaps[snaps.length - 1]
      if (!last || last.x !== item.x || last.y !== item.y) {
        snaps.push(item)
      } else {
        // Same point, different one-way rules (a viewport-sized slide's
        // 'start' 1 and 'end' -1 coincide) ⇒ reachable both ways. Copy:
        // `last` may be a stored raw target.
        // ponytail: any axis differs ⇒ both axes unrestricted; merge per axis
        // if 2D one-way grids ever need it
        const a = directionOf(last)
        const b = directionOf(item)
        if (a.x !== b.x || a.y !== b.y) {
          const { direction, ...merged } = last
          snaps[snaps.length - 1] = merged
        }
      }
    }
    return snaps
  }

  /** Go to the snap point before where the page is. */
  previous() {
    this.step(-1)
  }

  /** Go to the snap point after where the page is. */
  next() {
    this.step(1)
  }

  /**
   * Find the snap point closest to the page, then go to it when it lies in
   * `direction`, or to the following one in that direction. During a snap, the
   * page counts as already landed, so calling `next()` twice moves two points.
   */
  private step(direction: 1 | -1) {
    const snaps = this.computeSnaps()
    const { infinite } = this.lenis.options

    const offset = (snap: SnapItem, axis: 'x' | 'y') => {
      const { scroll, maxScroll } = this.lenis[axis]
      // a snap point can be above the top of the page or below its end
      const reachable = (coord: number) =>
        infinite ? coord : Math.max(0, Math.min(coord, maxScroll))
      const coord = snap[axis]
      return this.snapDelta(
        coord === undefined ? undefined : reachable(coord),
        reachable(this.destination?.[axis] ?? scroll),
        maxScroll
      )
    }
    const offsets = snaps.map((snap) => ({
      x: offset(snap, 'x'),
      y: offset(snap, 'y'),
    }))

    let closest = 0
    offsets.forEach(({ x, y }, i) => {
      const best = offsets[closest]!
      if (Math.hypot(x, y) < Math.hypot(best.x, best.y)) closest = i
    })
    const from = offsets[closest]
    if (!from) return

    // under 1px is where the page is: a browser can round the scroll position
    const main = Math.abs(from.x) > Math.abs(from.y) ? from.x : from.y
    if (Math.abs(main) >= 1 && Math.sign(main) === direction) {
      this.goTo(closest)
      return
    }

    // skip the snap points at the same place as the closest one
    for (let i = 1; i < snaps.length; i++) {
      let index = closest + i * direction
      if (infinite) index = (index + snaps.length) % snaps.length
      const to = offsets[index]
      if (!to) return
      if (Math.abs(to.x - from.x) >= 1 || Math.abs(to.y - from.y) >= 1) {
        this.goTo(index)
        return
      }
    }
  }

  goTo(index: number) {
    const snaps = this.computeSnaps()
    if (snaps.length === 0) return

    // Infinite mode has no endpoints — wrap the index so `next()` from the
    // last target reaches the first across the seam (and vice versa); core's
    // scrollTo then animates the short way over it. Otherwise clamp.
    const clamped = this.lenis.options.infinite
      ? ((index % snaps.length) + snaps.length) % snaps.length
      : Math.max(0, Math.min(index, snaps.length - 1))
    this.currentSnapIndex = clamped

    const currentSnap = snaps[clamped]
    if (currentSnap === undefined) return

    const target: { x?: number; y?: number } = {}
    if (currentSnap.x !== undefined) target.x = currentSnap.x
    if (currentSnap.y !== undefined) target.y = currentSnap.y

    // Instance `lock` (when set) overrides the target's own `lock`.
    const lock = this.options.lock ?? currentSnap.lock ?? false

    this.destination = target

    // Callback payloads carry the snap's coordinates (and lock), not its
    // callback or animation overrides.
    const { onSnap, lerp, duration, easing, ...snapData } = currentSnap

    // `scrollTo` runs the 2D target as one operation, firing onStart/onComplete
    // once for the whole snap — so 'start' / 'complete' emit once each.
    // Per-target animation overrides win over the instance's.
    const scroll = this.lenis.scrollTo(target, {
      duration: duration ?? this.options.duration,
      easing: easing ?? this.options.easing,
      lerp: lerp ?? this.options.lerp,
      lock,
      onStart: () => {
        this.emitter.emit('start', {
          index: clamped,
          ...snapData,
        })
      },
      onComplete: () => {
        this.emitter.emit('complete', {
          index: clamped,
          ...snapData,
        })
        onSnap?.({
          index: clamped,
          ...snapData,
        })
      },
    })

    // landed or interrupted, unless another snap took over
    void scroll.then(() => {
      if (this.destination === target) this.destination = undefined
    })
  }

  /**
   * Resolve a single threshold entry against a base dimension. Percentages
   * scale against `base`; numbers pass through as pixels.
   */
  private resolveThresholdValue(value: SnapThreshold, base: number): number {
    if (typeof value === 'string') {
      return (Number.parseFloat(value) / 100) * base
    }
    return value
  }

  /**
   * Threshold expressed as per-axis pixel values. Scalar / percentage inputs
   * resolve against each axis's viewport dimension independently; an axis
   * omitted from `{ x, y }` uses the default. Pass `Infinity` (per axis or
   * scalar) to disable the gate entirely.
   */
  private get resolvedThreshold(): { x: number; y: number } {
    const { distanceThreshold } = this.options
    const { x = DEFAULT_DISTANCE_THRESHOLD, y = DEFAULT_DISTANCE_THRESHOLD } =
      typeof distanceThreshold === 'object'
        ? distanceThreshold
        : { x: distanceThreshold, y: distanceThreshold }

    return {
      x: this.resolveThresholdValue(x, this.viewport.width),
      y: this.resolveThresholdValue(y, this.viewport.height),
    }
  }

  /** Common gate shared by the immediate (lock) and debounced snap paths. */
  private shouldSnap(e: GestureData): boolean {
    if (this.isStopped) return false
    // touch / drag: snap only on release — never while the finger / pointer
    // is held (a mid-gesture pause must not kick off a snap)
    if (!(isSteppedGesture(e) || RELEASE_EVENTS.has(e.event.type))) return false
    // Lenis locked (locked snap in flight, or a manual `lenis.lock()`) ⇒
    // core swallows gestures, so acting on them here would act on ghost
    // input — a flick mid-snap can't kick off a competing snap.
    if (this.lenis.isLocked) return false
    // Nothing scrollable (every axis `overflow: hidden`) ⇒ nothing to snap to.
    if (!this.lenis.isScrollable) return false
    return true
  }

  /**
   * Could any target resolve to `lock: true`? Cheap gate so the immediate
   * path doesn't run computeSnaps (style reads) on every gesture event when
   * nothing can grab. Instance-level `lock` overrides per-target values.
   */
  private get hasLocks(): boolean {
    if (this.options.lock !== undefined) return this.options.lock
    for (const snap of this.snaps.values()) if (snap.lock) return true
    for (const element of this.elements.values())
      if (element.options.lock) return true
    return false
  }

  private onGesture = (e: GestureData) => {
    // Input this Lenis let through (a nested scroller, data-lenis-prevent,
    // zoom, off-axis, locked…) is not ours to snap on — and must not restart
    // the debounce of a snap a real gesture already queued.
    if (e.ignored) return
    // A `lock` target grabs (CSS `scroll-snap-stop: always`): the moment it's
    // the pick, snap immediately — no debounce wait — and hold until landed.
    // Always direction-gated (pickDirectional), even in 'closest' mode: a
    // grab only makes sense for a target you're heading toward — measuring
    // plain proximity would rubber-band you back onto the target you're
    // scrolling away from. pickDirectional also skips the point you're
    // resting on (<1px), so a lock target lets you leave it.
    if (this.hasLocks && this.shouldSnap(e)) {
      const snaps = this.computeSnaps()
      if (snaps.length > 0) {
        const index = this.pickDirectional(snaps, e, this.resolvedThreshold)
        const target = index === -1 ? undefined : snaps[index]
        if (target && (this.options.lock ?? target.lock ?? false)) {
          // Cancel the queued debounced snap so it can't re-fire after the
          // grab and land somewhere else.
          this.onSnapDebounced.cancel()
          this.goTo(index)
          return
        }
      }
    }
    // Wheel and keyboard have no end event: the debounce is what tells us the
    // gesture is over. Touch / drag end explicitly (touchend / pointerup) — and
    // core has already folded the release fling into targetScroll — so snap
    // right there.
    if (isSteppedGesture(e)) {
      this.onSnapDebounced(e)
    } else {
      this.onSnapDebounced.cancel()
      this.onSnap(e)
    }
  }

  private onSnap = (e: GestureData) => {
    if (!this.shouldSnap(e)) return

    const snaps = this.computeSnaps()
    if (snaps.length === 0) return

    const threshold = this.resolvedThreshold
    const bestIndex =
      this.options.mode === 'directional'
        ? this.pickDirectional(snaps, e, threshold)
        : this.pickClosest(snaps, threshold)

    if (bestIndex === -1) return
    this.goTo(bestIndex)
  }

  /**
   * Per-axis offset from `current` to a snap coordinate. In infinite mode
   * positions live on a circle of length `maxScroll`, so take the shortest
   * signed arc — targets across the seam stay reachable (scrolling up from
   * the first section picks the last one), matching core's own shortest-path
   * rebase in `scrollTo`. `undefined` coords contribute 0 (axis untouched).
   */
  private snapDelta(
    coord: number | undefined,
    current: number,
    period: number
  ): number {
    if (coord === undefined) return 0
    const delta = coord - current
    if (this.lenis.options.infinite && period > 0) {
      return delta - Math.round(delta / period) * period
    }
    return delta
  }

  /**
   * Pick the snap closest to the scroll's natural resting position. Per-axis
   * threshold gates the nearest-neighbour search so a snap can't win just by
   * being close on one axis.
   */
  private pickClosest(
    snaps: SnapItem[],
    threshold: { x: number; y: number }
  ): number {
    // By the time the debounced handler runs, core has folded every gesture
    // delta into targetScroll (the resting point, wrapped to maxScroll in
    // infinite mode) — exact regardless of lerp/debounce timing. No delta
    // math needed.
    const predicted = {
      x: Math.ceil(this.lenis.x.targetScroll),
      y: Math.ceil(this.lenis.y.targetScroll),
    }

    let bestIndex = -1
    let bestDistance = Number.POSITIVE_INFINITY
    for (let i = 0; i < snaps.length; i++) {
      const snap = snaps[i]!
      const dx = this.snapDelta(snap.x, predicted.x, this.lenis.x.maxScroll)
      const dy = this.snapDelta(snap.y, predicted.y, this.lenis.y.maxScroll)

      if (snap.x !== undefined && Math.abs(dx) > threshold.x) continue
      if (snap.y !== undefined && Math.abs(dy) > threshold.y) continue

      if (!this.isReachable(snap, dx, dy)) continue

      const distance = Math.hypot(dx, dy)
      if (distance < bestDistance) {
        bestDistance = distance
        bestIndex = i
      }
    }
    return bestIndex
  }

  /**
   * One-way gate: a `direction` target is only a candidate when the scroll
   * has to travel that way, per axis, to reach it. `dx` / `dy` are the
   * offsets from the resting point; an axis you're already on (<1px) passes.
   */
  private isReachable(snap: SnapItem, dx: number, dy: number): boolean {
    const { x, y } = directionOf(snap)
    if (x !== undefined && Math.abs(dx) >= 1 && Math.sign(dx) !== x)
      return false
    if (y !== undefined && Math.abs(dy) >= 1 && Math.sign(dy) !== y)
      return false
    return true
  }

  /**
   * Slideshow / carousel selection. The gesture's *direction* (per axis)
   * picks the halfspace; we then return the snap closest to where the
   * scroll is heading (targetScroll) in that halfspace whose per-axis
   * offset is within `distanceThreshold`. A flick advances one snap from
   * the heading position — a fling hard enough to overshoot the adjacent
   * snap lands on the one past it.
   */
  private pickDirectional(
    snaps: SnapItem[],
    e: GestureData,
    threshold: { x: number; y: number }
  ): number {
    // Direction comes from the scroll's actual motion (lenis.direction =
    // velocity sign — immune to trackpad recoil deltas and seam-free in
    // infinite mode), falling back to the last gesture's sign once the
    // animation has settled (velocity = 0).
    const dirX = (this.lenis.x.direction || Math.sign(e.deltaX)) as -1 | 0 | 1
    const dirY = (this.lenis.y.direction || Math.sign(e.deltaY)) as -1 | 0 | 1
    if (dirX === 0 && dirY === 0) return -1

    // With `gestureOrientation: 'both'`, a gesture on either axis can drive the
    // scroll, so detection is axis-agnostic and a zero-direction axis must not
    // block a snap. Otherwise (single-axis gestures), a snap that needs to move
    // on a zero-direction axis isn't reachable — a horizontal flick can't
    // trigger a vertical snap.
    const anyDirection = this.lenis.options.gestureOrientation === 'both'

    const current = {
      x: this.lenis.x.targetScroll,
      y: this.lenis.y.targetScroll,
    }

    let bestIndex = -1
    let bestDistance = Number.POSITIVE_INFINITY
    for (let i = 0; i < snaps.length; i++) {
      const snap = snaps[i]!
      const dx = this.snapDelta(snap.x, current.x, this.lenis.x.maxScroll)
      const dy = this.snapDelta(snap.y, current.y, this.lenis.y.maxScroll)

      // Skip the snap we're already on (within sub-pixel rounding).
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue

      // Direction gate: every defined axis that needs to move must do so in
      // the gesture's direction on that axis. A zero-direction axis blocks a
      // snap that needs to move along it — unless `anyDirection` (then the
      // gesture may drive any axis, so skip the gate for that axis).
      if (
        snap.x !== undefined &&
        Math.abs(dx) >= 1 &&
        !(anyDirection && dirX === 0) &&
        Math.sign(dx) !== dirX
      )
        continue
      if (
        snap.y !== undefined &&
        Math.abs(dy) >= 1 &&
        !(anyDirection && dirY === 0) &&
        Math.sign(dy) !== dirY
      )
        continue

      // Reach gate: snap must sit within `distanceThreshold` of the current
      // scroll on each axis with a defined coord. Acts as a "max jump" so
      // we don't leap past plausible neighbours into a far-off target.
      if (snap.x !== undefined && Math.abs(dx) > threshold.x) continue
      if (snap.y !== undefined && Math.abs(dy) > threshold.y) continue

      if (!this.isReachable(snap, dx, dy)) continue

      const distance = Math.hypot(dx, dy)
      if (distance < bestDistance) {
        bestDistance = distance
        bestIndex = i
      }
    }
    return bestIndex
  }

  resize() {
    this.updatePadding()
    this.elements.forEach((element) => {
      element.onWrapperResize()
    })
  }
}

// Native release physics for touch scrolling, per platform.
//
// iOS (UIScrollView) is ported from fluid-scroll
// (https://github.com/ktiays/fluid-scroll, Apache-2.0, © 2023 ktiays): its
// `Recurrence` velocity tracker, its "approaching halt" release threshold and
// its `Scroller` deceleration.
//
// Android is the platform's own `VelocityTracker` (LSQ2) and `Scroller` fling,
// the ones Chrome for Android scrolls with.
//
// Units are px and ms: UIKit's points and Android's dp are both CSS px.

/** iOS: under this release speed (px/ms, both axes together) there is no fling: `approaching_halt` */
export const MIN_FLING_VELOCITY = 0.25
/** iOS: the velocity is multiplied by this every ms: `UIScrollView.DecelerationRate.normal` */
export const DECELERATION_RATE = 0.998
/** iOS: the glide ends once its velocity decays under this (px/ms): `VELOCITY_THRESHOLD` */
const STOP_VELOCITY = 0.01
/** iOS: the release velocity is read from this many last positions */
const RECURRENCE_SIZE = 4
/**
 * A pointer that didn't move for this long had stopped (ms): no fling when it
 * is then released, and what came before doesn't count for the velocity. UIKit
 * keeps getting touches from a resting finger, the web only gets events when it
 * moves, so this is Android's `ASSUME_POINTER_STOPPED_TIME`.
 */
const STALE_TIME = 40
/** Android: the release velocity is fitted over the positions of the last 100ms, 20 at most */
const HORIZON = 100
const HISTORY_SIZE = 20

/**
 * Release velocity of a held touch/drag on one axis.
 *
 * iOS is fluid-scroll's `Recurrence` strategy, the one it uses to match
 * `UIScrollView`: the last four positions give three speeds, oldest first. Each
 * pair of neighbours blends `0.4·older + 0.6·newer`, the second blend is
 * low-passed `0.8·first + 0.2·second`, and the release is
 * `0.75·first + 0.25·that`. The very last speed, taken while the finger lifts,
 * barely counts.
 *
 * Android is its `VelocityTracker`'s default `LSQ2` strategy: a parabola fitted
 * (least squares) through the positions of the last 100ms, read at the release.
 */
export class VelocityTracker {
  private readonly times: number[] = []
  private readonly positions: number[] = []
  private position = 0

  /** A new gesture starts at `time` */
  reset(time: number) {
    this.times.length = this.positions.length = 0
    this.position = 0
    this.add(0, time)
  }

  /** The pointer moved by `delta` px at `time` */
  add(delta: number, time: number) {
    const last = this.times.length - 1
    // it had stopped: start over from where it rested
    if (last >= 0 && time - this.times[last]! > STALE_TIME) {
      this.times.length = this.positions.length = 0
    }
    this.position += delta
    // two moves at the same time are one position: a coarse clock, or moves
    // the browser delivered together. Kept apart they are a vertical step,
    // which no curve fits
    if (last >= 0 && time === this.times[last]) {
      this.positions[last] = this.position
      return
    }
    this.times.push(time)
    this.positions.push(this.position)
    if (this.times.length > HISTORY_SIZE) {
      this.times.shift()
      this.positions.shift()
    }
  }

  /** The velocity (px/ms) of a pointer released at `time` */
  release(time: number, physics: 'ios' | 'android' = 'ios') {
    const count = this.times.length
    if (count < 2 || time - this.times[count - 1]! > STALE_TIME) return 0
    return physics === 'android' ? this.lsq2() : this.recurrence()
  }

  private recurrence() {
    const count = this.times.length
    const speeds: number[] = []
    for (let i = Math.max(1, count - RECURRENCE_SIZE + 1); i < count; i++) {
      const dt = this.times[i]! - this.times[i - 1]!
      // two positions at the same time give no speed
      if (dt > 0) {
        speeds.push((this.positions[i]! - this.positions[i - 1]!) / dt)
      }
    }
    if (speeds.length === 0) return 0
    if (speeds.length === 1) return speeds[0]!

    let previous: number | undefined
    let current: number | undefined
    for (let i = 1; i < speeds.length; i++) {
      const speed = 0.4 * speeds[i - 1]! + 0.6 * speeds[i]!
      if (current === undefined) {
        current = speed
      } else {
        previous = current
        current = 0.8 * current + 0.2 * speed
      }
    }

    return previous === undefined ? current! : 0.75 * previous + 0.25 * current!
  }

  private lsq2() {
    const last = this.times.length - 1
    const newest = this.times[last]!
    let first = last
    while (first > 0 && newest - this.times[first - 1]! <= HORIZON) first--
    const count = last - first + 1
    if (count < 3) {
      // two positions: the line through them
      const dt = newest - this.times[first]!
      return dt > 0 ? (this.positions[last]! - this.positions[first]!) / dt : 0
    }

    // position = a·t² + b·t + c with t = 0 at the newest: the velocity is b
    let st = 0
    let st2 = 0
    let st3 = 0
    let st4 = 0
    let sx = 0
    let stx = 0
    let st2x = 0
    for (let i = first; i <= last; i++) {
      const t = this.times[i]! - newest
      const x = this.positions[i]! - this.positions[last]!
      const t2 = t * t
      st += t
      st2 += t2
      st3 += t2 * t
      st4 += t2 * t2
      sx += x
      stx += t * x
      st2x += t2 * x
    }
    const tt = st2 - (st * st) / count
    const tx = stx - (st * sx) / count
    const tt2 = st3 - (st * st2) / count
    const t2x = st2x - (st2 * sx) / count
    const t2t2 = st4 - (st2 * st2) / count
    const denominator = tt * t2t2 - tt2 * tt2
    // no parabola through times that are (nearly) the same: rounding leaves a
    // denominator next to 0 and a velocity of any size and sign. The line
    // through them instead
    if (Math.abs(denominator) <= 1e-9 * tt * t2t2) {
      return tt > 0 ? tx / tt : 0
    }
    return (tx * t2t2 - t2x * tt2) / denominator
  }
}

/**
 * UIScrollView's deceleration as a duration + easing: the velocity is
 * multiplied by `rate` every ms (`UIScrollView.DecelerationRate`), so the
 * glide is `x(t) = v·(rateᵗ − 1) / ln(rate)` and reaches `|v| / −ln(rate)` px.
 * It ends once the velocity is under {@link STOP_VELOCITY}, or early, still at
 * speed, after `room` px (the scroll limit).
 *
 * With `q = rate^duration` the easing is `(1 − qᵖ) / (1 − q)`: frame-rate
 * independent, and its initial slope is the release velocity.
 */
export function glide(
  velocity: number,
  rate: number,
  room = Number.POSITIVE_INFINITY
) {
  const lnRate = Math.log(rate)
  const reach = Math.abs(velocity) / -lnRate
  const distance = Math.min(reach - STOP_VELOCITY / -lnRate, room)
  if (!(distance > 0)) return

  const q = 1 - distance / reach
  return {
    distance: Math.sign(velocity) * distance,
    duration: Math.log(q) / lnRate / 1000, // s
    easing: (p: number) => (1 - q ** p) / (1 - q),
  }
}

// android.widget.Scroller (Chromium: ui/events/mobile_scroller.cc)
/** Android: flings start at `ViewConfiguration`'s 50dp/s and are capped at its 8000dp/s (px/ms) */
const ANDROID_MIN_VELOCITY = 0.05
const ANDROID_MAX_VELOCITY = 8
const ANDROID_DECELERATION = Math.log(0.78) / Math.log(0.9)
const ANDROID_INFLEXION = 0.35
/** Scroll friction (0.015) × gravity × inches per meter × 160dpi × 0.84, in px/s² */
const ANDROID_FRICTION = 0.015 * 9.806_65 * 39.37 * 160 * 0.84

/**
 * Android's fling position over its duration (both 0-1): `Scroller`'s spline,
 * a cubic Bézier from (0, 0) to (1, 1) through (0.175, 0.5) and (0.35, 1).
 */
function androidSpline(time: number) {
  let low = 0
  let high = 1
  let x = time
  for (let i = 0; i < 24; i++) {
    x = (low + high) / 2
    const t = 3 * x * (1 - x) * ((1 - x) * 0.175 + x * 0.35) + x ** 3
    if (t > time) high = x
    else low = x
  }
  return 3 * x * (1 - x) * ((1 - x) * 0.5 + x) + x ** 3
}

/**
 * Android's fling as a duration + easing: `Scroller.fling()`. A release at `v`
 * px/s lasts `(0.35·v / friction) ^ (1 / (rate − 1))` s, reaches
 * `friction · (0.35·v / friction) ^ (rate / (rate − 1))` px and follows the
 * spline. Shorter and more abrupt than iOS at low speed, longer at high speed.
 * It stops early, still at speed, after `room` px (the scroll limit).
 */
export function androidFling(
  velocity: number,
  room = Number.POSITIVE_INFINITY
) {
  const speed = Math.min(Math.abs(velocity), ANDROID_MAX_VELOCITY)
  if (speed < ANDROID_MIN_VELOCITY || !(room > 0)) return

  const l = Math.log((ANDROID_INFLEXION * speed * 1000) / ANDROID_FRICTION)
  const reach =
    ANDROID_FRICTION *
    Math.exp((ANDROID_DECELERATION / (ANDROID_DECELERATION - 1)) * l)
  // the part of the fling that fits in the room
  let end = 1
  if (room < reach) {
    let low = 0
    for (let i = 0; i < 24; i++) {
      const middle = (low + end) / 2
      if (androidSpline(middle) * reach > room) end = middle
      else low = middle
    }
  }
  const scale = androidSpline(end)

  return {
    distance: Math.sign(velocity) * Math.min(reach, room),
    duration: Math.exp(l / (ANDROID_DECELERATION - 1)) * end, // s
    easing: (p: number) => androidSpline(p * end) / scale,
  }
}

import { clamp, damp } from './maths'
import type { EasingFunction, FromToOptions, OnUpdateCallback } from './types'

// Lerping asymptotically approaches the target but never exactly reaches it.
// Once the value is within EPSILON of the target the animation is considered
// completed and snapped to the exact target — preventing an effectively
// infinite, never-ending animation.
// A distance, not a comparison of both values rounded: a target on a rounding
// boundary (100.5) approached from below never rounds like its target does,
// so the animation never completed.
// The same value as on v2, smaller than a device pixel on any screen. At half
// a pixel, a wheel delta smaller than that completed on its first frame and
// the browser rounded it away, so a slow stream of them never moved the page
// (#215). Smaller only makes the invisible end of the animation longer: at
// the default lerp, each division by 10 holds `isScrolling`, `onComplete`,
// `scrollend` and a `scrollTo` lock about 0.4s more.
const EPSILON = 0.05

// Animate class to handle value animations with lerping or easing
export class Animate {
  isRunning = false
  value = 0
  from = 0
  to = 0
  currentTime = 0

  // These are instantiated in the fromTo method
  lerp?: number
  duration?: number
  easing?: EasingFunction
  onUpdate?: OnUpdateCallback

  // Advance the animation by deltaTime (in seconds)
  advance(deltaTime: number) {
    if (!this.isRunning) return

    let completed = false
    const { duration, easing, lerp, to } = this

    if (duration && easing) {
      this.currentTime += deltaTime
      const linearProgress = clamp(0, this.currentTime / duration, 1)

      completed = linearProgress >= 1
      const easedProgress = completed ? 1 : easing(linearProgress)
      this.value = this.from + (to - this.from) * easedProgress
    } else if (lerp) {
      this.value = damp(this.value, to, lerp * 60, deltaTime)
      if (Math.abs(to - this.value) < EPSILON) {
        this.value = to
        completed = true
      }
    } else {
      // If no easing or lerp, just jump to the end value
      this.value = to
      completed = true
    }

    if (completed) {
      this.stop()
    }

    // Call the onUpdate callback with the current value and completed status
    this.onUpdate?.(this.value, completed)
  }

  // Stop the animation
  stop() {
    this.isRunning = false
  }

  // Set up the animation from a starting value to an ending value
  fromTo(
    from: number,
    to: number,
    { lerp, duration, easing, onStart, onUpdate }: FromToOptions
  ) {
    this.from = this.value = from
    this.to = to
    this.lerp = lerp
    this.duration = duration
    this.easing = easing
    this.currentTime = 0
    this.isRunning = true

    onStart?.()
    this.onUpdate = onUpdate
  }
}

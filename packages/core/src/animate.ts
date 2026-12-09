import { clamp, damp } from './maths'
import type { EasingFunction, FromToOptions, OnUpdateCallback } from './types'

// Lerping asymptotically approaches the target but never exactly reaches it,
// so the raw value keeps trailing very long floating-point decimals. Once the
// value is within EPSILON of the target the animation is considered completed
// and snapped to the exact target — preventing an effectively infinite,
// never-ending animation.
// A distance, not a comparison of both values rounded to a grid: a target on a
// grid boundary (100.05 on a 0.1 grid) approached from below never rounds like
// its target does, so the animation never completed.
const EPSILON = 0.05

/**
 * Animate class to handle value animations with lerping or easing
 *
 * @example
 * const animate = new Animate()
 * animate.fromTo(0, 100, { duration: 1, easing: (t) => t })
 * animate.advance(0.5) // 50
 */
export class Animate {
  isRunning = false
  value = 0
  from = 0
  to = 0
  currentTime = 0

  // These are instanciated in the fromTo method
  lerp?: number
  duration?: number
  easing?: EasingFunction
  onUpdate?: OnUpdateCallback
  onCancel?: () => void

  /**
   * Advance the animation by the given delta time
   *
   * @param deltaTime - The time in seconds to advance the animation
   */
  advance(deltaTime: number) {
    if (!this.isRunning) return

    let completed = false

    if (this.duration && this.easing) {
      this.currentTime += deltaTime
      const linearProgress = clamp(0, this.currentTime / this.duration, 1)

      completed = linearProgress >= 1
      const easedProgress = completed ? 1 : this.easing(linearProgress)
      this.value = this.from + (this.to - this.from) * easedProgress
    } else if (this.lerp && this.lerp >= 1) {
      // no smoothing: land on the target this frame, settle on the next — so
      // the jump is seen as motion (velocity) before the animation completes
      completed = this.value === this.to
      this.value = this.to
    } else if (this.lerp) {
      this.value = damp(this.value, this.to, this.lerp * 60, deltaTime)
      if (Math.abs(this.to - this.value) < EPSILON) {
        this.value = this.to
        completed = true
      }
    } else {
      // If no easing or lerp, just jump to the end value
      this.value = this.to
      completed = true
    }

    // reached the target: not a cancellation, so bypass `stop()`
    if (completed) this.isRunning = false

    // Call the onUpdate callback with the current value and completed status
    this.onUpdate?.(this.value, completed)
  }

  /** Stop the animation — fires `onCancel` if it was still in flight */
  stop() {
    if (!this.isRunning) return
    this.isRunning = false
    this.onCancel?.()
  }

  /**
   * Set up the animation from a starting value to an ending value
   * with optional parameters for lerping, duration, easing, and onUpdate callback
   *
   * @param from - The starting value
   * @param to - The ending value
   * @param options - Options for the animation
   */
  fromTo(
    from: number,
    to: number,
    { lerp, duration, easing, onStart, onUpdate, onCancel }: FromToOptions
  ) {
    // a new run interrupts any in-flight one
    this.stop()
    this.onCancel = onCancel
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

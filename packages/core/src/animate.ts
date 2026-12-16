import { clamp, damp } from './maths'
import type { EasingFunction, FromToOptions, OnUpdateCallback } from './types'

const EPSILON = 0.05

// Animate class to handle value animations with lerping or easing
export class Animate {
  isRunning = false

  #value = 0
  #from = 0
  #to = 0
  #currentTime = 0
  #lerp?: number
  #duration?: number
  #easing?: EasingFunction
  #onUpdate?: OnUpdateCallback

  // Advance the animation by deltaTime (in seconds)
  advance(deltaTime: number) {
    if (!this.isRunning) return

    let completed = false
    const duration = this.#duration
    const easing = this.#easing
    const lerp = this.#lerp
    const to = this.#to

    if (duration && easing) {
      this.#currentTime += deltaTime
      const progress = clamp(0, this.#currentTime / duration, 1)
      completed = progress >= 1
      this.#value =
        this.#from + (to - this.#from) * (completed ? 1 : easing(progress))
    } else if (lerp) {
      this.#value = damp(this.#value, to, lerp * 60, deltaTime)
      if (Math.abs(to - this.#value) < EPSILON) {
        this.#value = to
        completed = true
      }
    } else {
      this.#value = to
      completed = true
    }

    if (completed) this.isRunning = false
    this.#onUpdate?.(this.#value, completed)
  }

  stop() {
    this.isRunning = false
  }

  fromTo(
    from: number,
    to: number,
    { lerp, duration, easing, onStart, onUpdate }: FromToOptions
  ) {
    this.#from = this.#value = from
    this.#to = to
    this.#lerp = lerp
    this.#duration = duration
    this.#easing = easing
    this.#currentTime = 0
    this.isRunning = true

    onStart?.()
    this.#onUpdate = onUpdate
  }
}

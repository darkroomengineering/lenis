import { userEvent } from 'vitest/browser'

type WheelDelta = { x: number; y?: number } | { x?: number; y: number }

/**
 * Wheel over an element and wait until the page has handled the event.
 *
 * `userEvent.wheel` resolves once Playwright has sent the wheel, which can be
 * before the browser dispatches it to the page. An assertion made right after
 * it could then run before Lenis saw the event.
 */
export async function wheel(element: Element, delta: WheelDelta) {
  const handled = new Promise<void>((resolve) => {
    window.addEventListener(
      'wheel',
      // a task, so every listener of this event has run by the time it resolves
      () => setTimeout(resolve),
      { once: true, capture: true, passive: true }
    )
  })

  await userEvent.wheel(element, { delta })
  await handled
}

/**
 * Dispatch a one-finger touch event.
 *
 * Desktop Firefox and WebKit have no `Touch` constructor, so this builds a
 * plain event with the touch lists Lenis reads.
 */
export function touch(
  target: Element,
  type: 'touchstart' | 'touchmove' | 'touchend',
  clientY: number,
  { clientX = 100, cancelable = true } = {}
) {
  const point = { identifier: 1, target, clientX, clientY }
  const event = new Event(type, { bubbles: true, cancelable, composed: true })
  const touches = type === 'touchend' ? [] : [point]
  Object.defineProperties(event, {
    touches: { value: touches },
    targetTouches: { value: touches },
    changedTouches: { value: [point] },
  })
  target.dispatchEvent(event)
  return event
}

export const wait = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms))

export const nextFrame = () =>
  new Promise((resolve) => requestAnimationFrame(resolve))

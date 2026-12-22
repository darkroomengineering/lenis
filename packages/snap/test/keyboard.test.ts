import { afterEach, beforeEach, expect, test } from 'vitest'

import Lenis from '../../core/index'
import Snap from '../index'

// With `keyboard.smooth`, a key reaches lenis/snap like a wheel does. Page Down
// scrolls most of a viewport in one event, far more than a wheel tick.

let lenis: Lenis
let snap: Snap
let content: HTMLElement

beforeEach(() => {
  content = document.createElement('div')
  content.style.cssText = 'position: relative; height: 5000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  snap.destroy()
  lenis.destroy()
  content.remove()
})

function press(key: string) {
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  )
}

test.each([
  { mode: 'closest' },
  { mode: 'directional' },
  { mode: 'directional', lock: true },
] as const)('%o: Page Down stops on the next snap point, not the one after', async (options) => {
  const page = window.innerHeight * 0.875
  const points = [0, page + 60, page * 2 + 120]

  lenis = new Lenis({ keyboard: { smooth: true } })
  snap = new Snap(lenis, { ...options, duration: 0.1, debounce: 300 })
  for (const point of points) snap.add(point)

  press('PageDown')

  await expect
    .poll(() => window.scrollY, { timeout: 5000 })
    .toBe(Math.round(points[1]!))
  await new Promise((resolve) => setTimeout(resolve, 500))
  expect(window.scrollY).toBe(Math.round(points[1]!))
})

import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../../core/index'
import Snap from '../index'

let lenis: Lenis
let snap: Snap
let content: HTMLElement

function dispatchWheel(deltaY: number) {
  content.dispatchEvent(
    new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
  )
}

beforeEach(() => {
  content = document.createElement('div')
  content.style.cssText = 'position: relative; height: 6000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  snap?.destroy()
  lenis?.destroy()
  content.remove()
})

test('directional mode snaps forward on positive delta and backward on negative delta', async () => {
  lenis = new Lenis({ autoRaf: true })
  snap = new Snap(lenis, {
    type: 'mandatory',
    mode: 'directional',
    duration: 0.1,
    debounce: 50,
  })

  snap.add(0)
  snap.add(1000)
  snap.add(2000)

  // Small downward wheel stays much closer to 0 than 1000, yet directional mode advances to 1000
  dispatchWheel(40)
  await expect.poll(() => window.scrollY, { timeout: 3000 }).toBe(1000)
  await expect.poll(() => lenis.isScrolling, { timeout: 3000 }).toBe(false)

  // Small upward wheel stays much closer to 1000 than 0, yet directional mode returns to 0
  dispatchWheel(-40)
  await expect.poll(() => window.scrollY, { timeout: 3000 }).toBe(0)
})

test('one-way direction: 1 / -1 element snaps only trigger in their matching scroll direction', async () => {
  const vh = window.innerHeight
  content.style.height = `${vh * 5}px`

  const slide0 = document.createElement('div')
  slide0.style.cssText = `position: absolute; top: 0px; width: 100%; height: ${vh}px`

  const tallSlide = document.createElement('div')
  tallSlide.style.cssText = `position: absolute; top: ${vh}px; width: 100%; height: ${vh * 2}px`

  const slide2 = document.createElement('div')
  slide2.style.cssText = `position: absolute; top: ${vh * 3}px; width: 100%; height: ${vh}px`

  content.append(slide0, tallSlide, slide2)

  lenis = new Lenis({ autoRaf: true })
  snap = new Snap(lenis, {
    type: 'mandatory',
    mode: 'directional',
    duration: 0.1,
    debounce: 50,
  })

  // Exercises the overloaded add(element, options) signature
  snap.add(slide0, { align: 'start' })
  snap.add(tallSlide, { align: 'start', direction: 1 })
  snap.add(tallSlide, { align: 'end', direction: -1 })
  snap.add(slide2, { align: 'start' })

  // Down from 0 -> lands on tallSlide start (vh)
  dispatchWheel(40)
  await expect.poll(() => window.scrollY, { timeout: 3000 }).toBe(vh)
  await expect.poll(() => lenis.isScrolling, { timeout: 3000 }).toBe(false)

  // Down from vh -> skips tallSlide end (2 * vh, direction: -1) and lands on slide2 (3 * vh)
  dispatchWheel(40)
  await expect.poll(() => window.scrollY, { timeout: 3000 }).toBe(vh * 3)
  await expect.poll(() => lenis.isScrolling, { timeout: 3000 }).toBe(false)

  // Up from 3 * vh -> lands on tallSlide end (2 * vh, direction: -1)
  dispatchWheel(-40)
  await expect.poll(() => window.scrollY, { timeout: 3000 }).toBe(vh * 2)
  await expect.poll(() => lenis.isScrolling, { timeout: 3000 }).toBe(false)

  // Up from 2 * vh -> skips tallSlide start (vh, direction: 1) and lands on slide0 (0)
  dispatchWheel(-40)
  await expect.poll(() => window.scrollY, { timeout: 3000 }).toBe(0)
})

test('lock: true locks Lenis during snap animation and unlocks on completion', async () => {
  let lockedDuringStart = false
  let completed = false

  lenis = new Lenis({ autoRaf: true })
  snap = new Snap(lenis, {
    type: 'mandatory',
    mode: 'directional',
    lock: true,
    duration: 0.15,
    debounce: 50,
    onSnapStart: () => {
      lockedDuringStart = lenis.isLocked
    },
    onSnapComplete: () => {
      completed = true
    },
  })

  snap.add(0)
  snap.add(1000)

  dispatchWheel(40)
  await expect.poll(() => completed, { timeout: 3000 }).toBe(true)

  expect(lockedDuringStart).toBe(true)
  expect(lenis.isLocked).toBe(false)
  expect(window.scrollY).toBe(1000)
})

test('destroy cancels a pending debounced snap', async () => {
  let snapped = false

  lenis = new Lenis({ autoRaf: true })
  snap = new Snap(lenis, {
    type: 'mandatory',
    mode: 'directional',
    duration: 0.1,
    debounce: 100,
    onSnapStart: () => {
      snapped = true
    },
  })

  snap.add(0)
  snap.add(1000)

  dispatchWheel(40)
  snap.destroy()

  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(snapped).toBe(false)
})

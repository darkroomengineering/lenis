import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { LenisOptions } from '../index'
import Lenis from '../index'
import { wait, wheel } from './helpers'

// `scrollTo` on the page: its targets, its promise and its callbacks

const root = document.documentElement

let lenis: Lenis
let content: HTMLElement
let target: HTMLElement

function createLenis(options?: LenisOptions) {
  lenis = new Lenis(options)
  return lenis
}

beforeEach(() => {
  content = document.createElement('div')
  content.style.cssText = 'position: relative; height: 5000px'
  target = document.createElement('div')
  target.id = 'target'
  target.style.cssText = 'position: absolute; top: 2000px; height: 100px'
  content.append(target)
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  vi.restoreAllMocks()
  lenis.destroy()
  root.style.removeProperty('scroll-padding-top')
  content.remove()
})

test('a target is a number, a keyword, a selector or an element', () => {
  createLenis()
  const land = (to: number | string | HTMLElement) => {
    lenis.scrollTo(to, { immediate: true })
    return window.scrollY
  }

  expect(land(500)).toBe(500)
  expect(land('bottom')).toBe(lenis.maxScroll)
  expect(land('top')).toBe(0)
  expect(land('#target')).toBe(2000)
  expect(land('#top')).toBe(0)
  expect(land(target)).toBe(2000)
  // out of range
  expect(land(99999)).toBe(lenis.maxScroll)
  expect(land(-100)).toBe(0)
})

test('offset, scroll-margin and scroll-padding move the target', () => {
  createLenis()

  target.style.scrollMarginTop = '30px'
  root.style.scrollPaddingTop = '10%'
  lenis.scrollTo(target, { immediate: true, offset: -5 })

  const padding = root.clientHeight * 0.1
  // the browser rounds the position to its own grid
  expect(window.scrollY).toBeCloseTo(2000 - 30 - padding - 5, 0)
})

test('the promise tells whether the scroll reached its target', async () => {
  createLenis()
  vi.spyOn(console, 'warn').mockReturnValue(undefined)

  expect(await lenis.scrollTo(500, { duration: 0.1 })).toBe(true)
  expect(await lenis.scrollTo(600, { immediate: true })).toBe(true)
  // already there
  expect(await lenis.scrollTo(600)).toBe(true)
  expect(await lenis.scrollTo('#missing')).toBe(false)
  expect(console.warn).toHaveBeenCalledOnce()
})

test.for([
  { name: 'reset()', interrupt: () => lenis.reset() },
  { name: 'destroy()', interrupt: () => lenis.destroy() },
  { name: 'another scrollTo', interrupt: () => lenis.scrollTo(0) },
  {
    name: 'a wheel',
    interrupt: () =>
      content.dispatchEvent(
        new WheelEvent('wheel', { deltaY: 10, bubbles: true, cancelable: true })
      ),
  },
])('$name interrupts a scrollTo', async ({ interrupt }) => {
  createLenis()
  let completed = false

  const scroll = lenis.scrollTo(3000, {
    duration: 1,
    onComplete: () => (completed = true),
  })
  await expect.poll(() => window.scrollY).toBeGreaterThan(0)
  void interrupt()

  expect(await scroll).toBe(false)
  expect(completed).toBe(false)
})

test('userData is readable until the scroll is over', async () => {
  createLenis()
  const seen = new Set<unknown>()
  lenis.on('scroll', ({ userData }) => seen.add(userData.from))

  await lenis.scrollTo(500, { duration: 0.1, userData: { from: 'menu' } })

  expect([...seen]).toEqual(['menu'])
  expect(lenis.userData).toEqual({})
})

test('a scroll event comes after the page has moved', async () => {
  createLenis()
  const gaps: number[] = []
  lenis.on('scroll', ({ scroll }) =>
    gaps.push(Math.abs(scroll - window.scrollY))
  )

  await lenis.scrollTo(1000, { duration: 0.2 })

  expect(gaps.length).toBeGreaterThan(3)
  // the browser rounds the position, but it is the one of this frame
  expect(Math.max(...gaps)).toBeLessThanOrEqual(1)
})

test('programmatic sets the default animation of scrollTo', async () => {
  createLenis({ programmatic: { duration: 0.2, easing: (t) => t } })
  const start = performance.now()

  await lenis.scrollTo(1000)
  expect(performance.now() - start).toBeGreaterThan(150)

  // the options of the call come first
  void lenis.scrollTo(0, { duration: 5 })
  await wait(400)
  expect(window.scrollY).toBeGreaterThan(0)
})

test('with prefers-reduced-motion, scrollTo jumps and the wheel is barely smoothed', async () => {
  const { matchMedia } = window
  vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
    query.includes('prefers-reduced-motion')
      ? ({ matches: true } as MediaQueryList)
      : matchMedia.call(window, query)
  )
  createLenis()
  expect(lenis.prefersReducedMotion).toBe(true)

  void lenis.scrollTo(1000, { duration: 2 })
  expect(window.scrollY).toBe(1000)

  const positions: number[] = []
  lenis.on('scroll', ({ scroll }) => positions.push(scroll))
  await wheel(content, { y: 300 })
  await expect.poll(() => window.scrollY).toBe(1300)
  // 63% of the way in the first frame, 10% without reduced motion
  expect(positions[0]).toBeGreaterThan(1150)
})

test('respectReducedMotion: false keeps the animation', () => {
  vi.spyOn(window, 'matchMedia').mockReturnValue({
    matches: true,
  } as MediaQueryList)
  createLenis({ respectReducedMotion: false })

  void lenis.scrollTo(1000)

  expect(window.scrollY).toBe(0)
  expect(lenis.isScrolling).toBe('smooth')
})

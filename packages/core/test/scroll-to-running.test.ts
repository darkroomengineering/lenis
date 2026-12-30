import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../index'
import type { LenisOptions } from '../index'
import { wheel } from './helpers'

// `scrollTo` completes at once when there is nothing to scroll (#378). While
// a scroll is running, `targetScroll` says nothing about where the page is or
// ends up, so a match with it is not a reason to complete

let lenis: Lenis
let content: HTMLElement

beforeEach(() => {
  content = document.createElement('div')
  content.style.height = '5000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  lenis.destroy()
  content.remove()
})

// Wheel to 800 and stop the clock partway
async function glide(options?: LenisOptions) {
  lenis = new Lenis(options)
  lenis.raf(1000)
  await wheel(content, { y: 800 })
  lenis.raf(1100)
  expect(lenis.targetScroll).toBe(800)
  expect(lenis.scroll).toBeGreaterThan(0)
  expect(lenis.scroll).toBeLessThan(800)
}

test('scrollTo the start replaces a scroll that has not moved yet', () => {
  lenis = new Lenis()
  lenis.raf(1000)
  let completed = 0

  lenis.scrollTo(500)
  lenis.scrollTo(0, { onComplete: () => completed++ })
  for (let time = 1100; time <= 5000; time += 100) lenis.raf(time)

  expect(window.scrollY).toBe(0)
  expect(completed).toBe(1)
})

test('an animated scroll started in onStart keeps its own completion callback', () => {
  lenis = new Lenis({ respectReducedMotion: false })
  lenis.raf(1000)
  const completed: string[] = []

  lenis.scrollTo(400, {
    onStart: () => {
      lenis.scrollTo(800, {
        duration: 0.1,
        onComplete: () => completed.push('replacement'),
      })
    },
    onComplete: () => completed.push('original'),
  })
  lenis.raf(1200)

  expect(window.scrollY).toBe(800)
  expect(completed).toEqual(['replacement'])
})

test('an immediate scrollTo jumps to where a wheel is already heading', async () => {
  await glide()
  let completedAt = -1

  lenis.scrollTo(800, {
    immediate: true,
    onComplete: () => (completedAt = window.scrollY),
  })

  expect(completedAt).toBe(800)
  expect(window.scrollY).toBe(800)
})

test('a locked scrollTo locks until it gets where a wheel is already heading', async () => {
  await glide()
  let completedAt = -1

  lenis.scrollTo(800, {
    lock: true,
    onComplete: () => (completedAt = window.scrollY),
  })
  expect(lenis.isLocked).toBe(true)
  expect(completedAt).toBe(-1)

  for (let time = 1200; time <= 5000; time += 100) lenis.raf(time)
  expect(completedAt).toBe(800)
  expect(lenis.isLocked).toBe(false)
})

test('scrollTo completes at once when there is nothing to scroll', () => {
  content.style.height = '10px'
  lenis = new Lenis()
  const calls: string[] = []

  lenis.scrollTo(500, {
    onStart: () => calls.push('start'),
    onComplete: () => calls.push('complete'),
  })

  expect(calls).toEqual(['start', 'complete'])
  expect(lenis.isScrolling).toBe(false)
})

test('a wheel past the end does not restart the scroll to the end', async () => {
  content.style.height = `${window.innerHeight + 800}px`
  await glide({ duration: 1, easing: (t) => t })

  await wheel(content, { y: 100 })
  lenis.raf(2000)

  expect(window.scrollY).toBe(800)
  expect(lenis.isScrolling).toBe(false)
})

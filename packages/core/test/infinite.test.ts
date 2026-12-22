import { afterEach, beforeEach, expect, test } from 'vitest'

import Lenis from '../index'
import { wheel } from './helpers'

let lenis: Lenis
let content: HTMLElement

beforeEach(() => {
  content = document.createElement('div')
  content.style.height = '5000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
  lenis = new Lenis({ infinite: true })
})

afterEach(() => {
  lenis.destroy()
  content.remove()
})

test('a wheel up from the top goes on at the bottom', async () => {
  const { maxScroll } = lenis

  await wheel(content, { y: -300 })

  // the raw value goes on past the edge, the public one is wrapped
  expect(lenis.rawTargetScroll).toBe(-300)
  expect(lenis.targetScroll).toBe(maxScroll - 300)
  await expect
    .poll(() => window.scrollY, { timeout: 5000 })
    .toBe(maxScroll - 300)
  await expect.poll(() => lenis.isScrolling, { timeout: 5000 }).toBe(false)
  expect(lenis.scroll).toBe(maxScroll - 300)
})

test('scrollTo takes the short way over the edge', async () => {
  const { maxScroll } = lenis
  lenis.scrollTo(100, { immediate: true })
  const positions: number[] = []
  const directions = new Set<number>()
  lenis.on('scroll', ({ scroll, velocity, direction }) => {
    positions.push(scroll)
    if (velocity !== 0) directions.add(direction)
  })

  await lenis.scrollTo(maxScroll - 100, { duration: 0.2 })

  expect(window.scrollY).toBe(maxScroll - 100)
  // backwards over the top, never through the middle of the page
  expect([...directions]).toEqual([-1])
  expect(positions.some((p) => p > 200 && p < maxScroll - 200)).toBe(false)
})

import { afterEach, beforeEach, expect, test } from 'vitest'

import type { LenisOptions } from '../index'
import Lenis from '../index'

let lenis: Lenis
let content: HTMLElement

const linear = (t: number) => t

function createLenis(options: LenisOptions = {}) {
  lenis = new Lenis(options)
  lenis.raf(1)
}

function wheel(deltaY: number) {
  window.dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true }))
}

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
  window.scrollTo(0, 0)
})

test('scrollTo the current position cancels a scroll that just started', () => {
  createLenis()
  let completed = 0

  lenis.scrollTo(1000, { duration: 1, easing: linear })
  lenis.scrollTo(0, {
    duration: 1,
    easing: linear,
    onComplete: () => completed++,
  })
  expect(completed).toBe(0)
  lenis.raf(501)
  lenis.raf(1001)

  expect(window.scrollY).toBe(0)
  expect(completed).toBe(1)
})

test('an immediate scrollTo the current position stops a running scroll', () => {
  createLenis()
  lenis.scrollTo(1000, { duration: 1, easing: linear })
  lenis.raf(501)
  expect(window.scrollY).toBe(500)

  lenis.scrollTo(lenis.scroll, { immediate: true })
  lenis.raf(1001)

  expect(window.scrollY).toBe(500)
})

test('an immediate scrollTo where a wheel is heading gets there at once', () => {
  createLenis({ wheel: { duration: 1, easing: linear } })
  wheel(1000)
  lenis.raf(501)
  const target = lenis.targetScroll
  expect(window.scrollY).toBeLessThan(target)
  let completedAt = 0

  lenis.scrollTo(target, {
    immediate: true,
    onComplete: () => (completedAt = window.scrollY),
  })

  expect(completedAt).toBe(target)
})

test('scrollTo the position the page rests on completes at once', () => {
  createLenis()
  const calls: string[] = []

  lenis.scrollTo(0, {
    onStart: () => calls.push('start'),
    onComplete: () => calls.push('complete'),
  })

  expect(calls).toEqual(['start', 'complete'])
})

test('a wheel past the end of the page does not restart the scroll to it', () => {
  createLenis({ wheel: { duration: 1, easing: linear } })
  wheel(100000)
  lenis.raf(501)
  expect(lenis.targetScroll).toBe(lenis.maxScroll)

  wheel(100)
  lenis.raf(1001)

  expect(lenis.scroll).toBe(lenis.maxScroll)
})

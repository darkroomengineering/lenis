import { afterEach, beforeEach, expect, test } from 'vitest'
import type { LenisOptions } from '../index'
import Lenis from '../index'
import { wheel } from './helpers'

// `orientation: 'both'` scrolls the two axes of the page at once

const root = document.documentElement

let lenis: Lenis
let content: HTMLElement
let target: HTMLElement

function createLenis(options: LenisOptions = {}) {
  lenis = new Lenis({ orientation: 'both', ...options })
  return lenis
}

const position = () => ({ x: window.scrollX, y: window.scrollY })

beforeEach(() => {
  content = document.createElement('div')
  content.style.cssText = 'position: relative; width: 5000px; height: 4000px'
  target = document.createElement('div')
  target.style.cssText =
    'position: absolute; left: 1500px; top: 1000px; width: 100px; height: 100px'
  content.append(target)
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  lenis.destroy()
  root.style.removeProperty('overflow-x')
  content.remove()
  window.scrollTo(0, 0)
})

test('one wheel drives both axes', async () => {
  createLenis()

  await wheel(content, { x: 200, y: 300 })

  expect(lenis.x.targetScroll).toBe(200)
  expect(lenis.y.targetScroll).toBe(300)
  await expect.poll(position, { timeout: 5000 }).toEqual({ x: 200, y: 300 })
})

test('scrollTo({ x, y }) is one operation: its callbacks run once, at the end of both axes', async () => {
  createLenis()
  const calls: string[] = []

  const completed = await lenis.scrollTo(
    { x: 1000, y: 200 },
    {
      lerp: 0.3,
      onStart: () => calls.push('start'),
      onComplete: () => calls.push('complete'),
    }
  )

  expect(completed).toBe(true)
  expect(calls).toEqual(['start', 'complete'])
  expect(position()).toEqual({ x: 1000, y: 200 })
  expect(lenis.isScrolling).toBe(false)
})

test('a scroll of one axis leaves the other where it is', async () => {
  createLenis()
  lenis.scrollTo({ x: 300, y: 400 }, { immediate: true })

  await lenis.x.scrollTo(800, { duration: 0.1 })
  expect(position()).toEqual({ x: 800, y: 400 })

  await lenis.scrollTo({ y: 900 }, { duration: 0.1 })
  expect(position()).toEqual({ x: 800, y: 900 })
})

test('scrollTo an element lines up both axes, with an offset for each', () => {
  createLenis()

  lenis.scrollTo(target, { immediate: true })
  expect(position()).toEqual({ x: 1500, y: 1000 })

  lenis.scrollTo(target, { immediate: true, offset: { x: -50, y: 20 } })
  expect(position()).toEqual({ x: 1450, y: 1020 })

  lenis.scrollTo(target, { immediate: true, offset: -100 })
  expect(position()).toEqual({ x: 1400, y: 900 })
})

test('the getters of the instance read the vertical axis', () => {
  createLenis()

  lenis.scrollTo({ x: 300, y: 400 }, { immediate: true })

  expect(lenis.scroll).toBe(400)
  expect(lenis.targetScroll).toBe(400)
  expect(lenis.maxScroll).toBe(lenis.y.maxScroll)
  expect(lenis.progress).toBe(lenis.y.progress)
  expect(lenis.x.scroll).toBe(300)
  expect(lenis.x.maxScroll).toBe(root.scrollWidth - root.clientWidth)

  // a number is a vertical target
  lenis.scrollTo(500, { immediate: true })
  expect(position()).toEqual({ x: 300, y: 500 })
})

test('an axis with overflow: hidden stays still while the other scrolls', async () => {
  root.style.overflowX = 'hidden'
  createLenis()

  expect(lenis.x.isScrollable).toBe(false)
  expect(lenis.y.isScrollable).toBe(true)
  expect(lenis.isScrollable).toBe(true)

  await wheel(content, { x: 200, y: 300 })
  await expect.poll(position, { timeout: 5000 }).toEqual({ x: 0, y: 300 })
})

test('a native scroll is read on both axes', async () => {
  createLenis()

  window.scrollTo(120, 340)

  await expect.poll(() => lenis.x.scroll).toBe(120)
  expect(lenis.y.scroll).toBe(340)
})

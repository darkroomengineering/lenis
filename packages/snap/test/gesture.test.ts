import { afterEach, beforeEach, expect, test } from 'vitest'
import type { LenisOptions } from '../../core/index'
import Lenis from '../../core/index'
import { touch, wait } from '../../core/test/helpers'
import type { SnapOptions } from '../index'
import Snap from '../index'

// Which target a gesture snaps to

let lenis: Lenis
let snap: Snap
let content: HTMLElement

function setup(options: SnapOptions = {}, lenisOptions: LenisOptions = {}) {
  lenis = new Lenis(lenisOptions)
  snap = new Snap(lenis, { duration: 0.1, debounce: 50, ...options })
}

function wheel(deltaY: number, target: Element = content) {
  target.dispatchEvent(
    new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
  )
}

/** Wait until the page rests and no snap is pending */
async function settle() {
  await wait(150)
  await expect.poll(() => lenis.isScrolling, { timeout: 5000 }).toBe(false)
  await wait(100)
  return window.scrollY
}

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

test('directional: a small wheel goes on to the next target that way', async () => {
  setup()
  for (const point of [0, 400, 800]) snap.add(point)

  wheel(100)
  expect(await settle()).toBe(400)

  wheel(-100)
  expect(await settle()).toBe(0)
})

test('closest: a small wheel comes back', async () => {
  setup({ mode: 'closest' })
  for (const point of [0, 400, 800]) snap.add(point)

  wheel(100)

  expect(await settle()).toBe(0)
})

test('a target further than distanceThreshold is left alone', async () => {
  setup({ distanceThreshold: 200 })
  snap.add(400)

  wheel(100)
  expect(await settle()).toBe(100)

  wheel(150)
  expect(await settle()).toBe(400)
})

test('the default distanceThreshold is half of the viewport', async () => {
  setup()
  const half = document.documentElement.clientHeight / 2
  snap.add(100 + half + 20)

  wheel(100)
  expect(await settle()).toBe(100)

  wheel(40)
  expect(await settle()).toBe(100 + half + 20)
})

test('a one-way target only catches a scroll in its direction', async () => {
  setup()
  snap.add(400, { direction: -1 })

  wheel(100)
  expect(await settle()).toBe(100)

  lenis.scrollTo(700, { immediate: true })
  wheel(-100)
  expect(await settle()).toBe(400)
})

test('a locked target grabs at once and holds until it lands', async () => {
  setup({ debounce: 5000 })
  snap.add(400, { lock: true })
  snap.add(800)

  wheel(100)
  // no wait for the end of the wheel
  expect(lenis.isLocked).toBe(true)
  // swallowed by the lock
  wheel(300)

  await expect.poll(() => window.scrollY).toBe(400)
  await expect.poll(() => lenis.isLocked).toBe(false)
})

test('a gesture Lenis ignores does not snap', async () => {
  setup()
  const prevented = document.createElement('div')
  prevented.setAttribute('data-lenis-prevent', '')
  content.append(prevented)
  snap.add(400)

  wheel(100, prevented)
  expect(await settle()).toBe(0)

  lenis.lock()
  wheel(100)
  expect(await settle()).toBe(0)
})

test('stop() leaves the scroll alone, start() snaps again', async () => {
  setup()
  snap.add(400)

  snap.stop()
  wheel(100)
  expect(await settle()).toBe(100)

  snap.start()
  wheel(50)
  expect(await settle()).toBe(400)
})

test('a touch snaps when the finger lifts, not before', async () => {
  setup({}, { touch: { smooth: true } })
  snap.add(400)
  let started = 0
  snap.on('start', () => started++)

  touch(content, 'touchstart', 500)
  touch(content, 'touchmove', 400)
  await wait(200)
  expect(started).toBe(0)

  touch(content, 'touchend', 400)
  expect(started).toBe(1)
  expect(await settle()).toBe(400)
})

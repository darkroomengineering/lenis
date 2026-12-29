import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import Lenis from '../../core/index'
import type { SnapOptions } from '../index'
import Snap from '../index'

let lenis: Lenis
let snap: Snap
let content: HTMLElement

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

async function setup(options: SnapOptions, points: number[]) {
  lenis = new Lenis({ autoRaf: true })
  snap = new Snap(lenis, { duration: 0.1, debounce: 20, ...options })
  for (const point of points) snap.add(point)
}

// a trackpad swipe sideways: it moves nothing on a vertical page
function swipeSideways() {
  window.dispatchEvent(
    new WheelEvent('wheel', { deltaX: 8, deltaY: 0, cancelable: true })
  )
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

test.each(['mandatory', 'proximity'] as const)(
  '%s: an event that scrolls nothing leaves the page on its snap point',
  async (type) => {
    let started = 0
    await setup(
      {
        type,
        distanceThreshold: 500,
        onSnapStart: () => {
          started++
        },
      },
      [0, 300, 600]
    )

    window.scrollTo(0, 300)
    await nextFrame()
    await nextFrame()
    expect(lenis.scroll).toBe(300)

    swipeSideways()
    await sleep(300)

    expect(window.scrollY).toBe(300)
    expect(started).toBe(0)

    // next() goes on from the snap point the page is on
    snap.next()
    await expect.poll(() => window.scrollY).toBe(600)
  }
)

test('mandatory: a scroll that ends near a snap point goes to it', async () => {
  await setup({ type: 'mandatory' }, [0, 100])

  window.dispatchEvent(
    new WheelEvent('wheel', { deltaX: 0, deltaY: 60, cancelable: true })
  )

  await expect.poll(() => window.scrollY, { timeout: 3000 }).toBe(100)
})

test.each(['mandatory', 'proximity'] as const)(
  '%s: a wheel that heads exactly to a snap point snaps to it',
  async (type) => {
    let started = 0
    let completedAt = -1
    // no autoRaf: the test moves the clock
    lenis = new Lenis()
    snap = new Snap(lenis, {
      type,
      debounce: 0,
      duration: 1,
      easing: (t) => t,
      onSnapStart: () => {
        started++
      },
      onSnapComplete: () => {
        completedAt = window.scrollY
      },
    })
    for (const point of [0, 300]) snap.add(point)

    lenis.raf(1000)
    window.dispatchEvent(
      new WheelEvent('wheel', { deltaX: 0, deltaY: 300, cancelable: true })
    )
    lenis.raf(1100)
    expect(lenis.targetScroll).toBe(300)

    await expect.poll(() => started).toBe(1)
    expect(completedAt).toBe(-1)

    // halfway through the snap's own duration
    const from = lenis.scroll
    lenis.raf(1600)
    expect(lenis.scroll).toBeCloseTo((from + 300) / 2)
    expect(completedAt).toBe(-1)

    lenis.raf(2100)
    expect(completedAt).toBe(300)
    expect(started).toBe(1)
  }
)

// an element centered near the top of the page has a negative snap point
test('next() goes down the page when a snap point is negative', async () => {
  await setup({}, [-300, 100, 1000])

  snap.next()
  await expect.poll(() => window.scrollY).toBe(100)

  snap.next()
  await expect.poll(() => window.scrollY).toBe(1000)
})

// they are all at the top of the page, where it already is
test('next() skips the snap points above the top of the page', async () => {
  await setup({}, [-300, -100, 0, 500])

  snap.next()
  await expect.poll(() => window.scrollY).toBe(500)

  snap.previous()
  await expect.poll(() => window.scrollY).toBe(0)
})

test('next() and previous() start from where the page is', async () => {
  window.scrollTo(0, 700)
  await setup({}, [0, 300, 600, 900])

  snap.next()
  await expect.poll(() => window.scrollY).toBe(900)
  await expect.poll(() => lenis.isScrolling).toBe(false)
  // Lenis ignores a native scroll in the frame its own scroll ends
  await nextFrame()
  await nextFrame()

  // the page moves without a snap
  window.scrollTo(0, 400)
  await expect.poll(() => lenis.scroll).toBe(400)

  snap.previous()
  await expect.poll(() => window.scrollY).toBe(300)
})

test('next() twice in a row moves two snap points', async () => {
  await setup({}, [0, 300, 600, 900])

  snap.next()
  snap.next()
  await expect.poll(() => window.scrollY).toBe(600)
  await expect.poll(() => lenis.isScrolling).toBe(false)
  expect(window.scrollY).toBe(600)
})

test('next() past the last snap point does not go back up', async () => {
  window.scrollTo(0, 1200)
  await setup({}, [0, 300, 600])

  snap.next()
  await sleep(300)
  expect(window.scrollY).toBe(1200)
})

test('onSnapStart is called with reduced motion', async () => {
  const matchMedia = vi
    .spyOn(window, 'matchMedia')
    .mockReturnValue({ matches: true } as MediaQueryList)
  const calls: string[] = []
  await setup(
    {
      onSnapStart: () => calls.push('start'),
      onSnapComplete: () => calls.push('complete'),
    },
    [0, 1000]
  )
  matchMedia.mockRestore()

  snap.next()

  expect(calls).toEqual(['start', 'complete'])
  expect(window.scrollY).toBe(1000)
})

// a short last section can't reach the top of the viewport
test.each(['mandatory', 'proximity'] as const)(
  '%s: the page can stay at its end, before the last snap point',
  async (type) => {
    let started = 0
    const { innerHeight } = window
    content.style.height = `${innerHeight * 2 + 200}px`
    window.scrollTo(0, innerHeight + 200)
    await setup({ type, onSnapStart: () => started++ }, [
      0,
      innerHeight,
      innerHeight * 2,
    ])
    expect(lenis.scroll).toBe(lenis.limit)

    window.dispatchEvent(
      new WheelEvent('wheel', { deltaX: 0, deltaY: 60, cancelable: true })
    )
    await sleep(300)

    expect(window.scrollY).toBe(lenis.limit)
    expect(started).toBe(0)
  }
)

test('mandatory: the page can stay at its top, after the first snap point', async () => {
  await setup({ type: 'mandatory' }, [-300, 200])

  window.dispatchEvent(
    new WheelEvent('wheel', { deltaX: 0, deltaY: 10, cancelable: true })
  )
  await sleep(300)
  await expect.poll(() => lenis.isScrolling).toBe(false)

  expect(window.scrollY).toBe(0)
})

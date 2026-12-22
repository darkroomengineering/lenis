import { afterEach, beforeEach, expect, test } from 'vitest'
import type { GestureData, LenisOptions } from '../index'
import Lenis from '../index'
import { touch, wait, wheel } from './helpers'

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

function wheelEvent(init: WheelEventInit) {
  return new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
}

/** The `ignored` flag of every gesture of a new instance */
function collectIgnored(options: LenisOptions = {}) {
  lenis = new Lenis(options)
  const ignored: (boolean | undefined)[] = []
  lenis.on('gesture', (data) => ignored.push(data.ignored))
  return ignored
}

test('onGesture can cancel a gesture', async () => {
  let gestures = 0
  lenis = new Lenis({ onGesture: () => false })
  lenis.on('gesture', () => gestures++)

  const event = wheelEvent({ deltaY: 300 })
  content.dispatchEvent(event)

  // the browser is free to handle it
  expect(event.defaultPrevented).toBe(false)
  expect(lenis.targetScroll).toBe(0)
  expect(gestures).toBe(0)
})

test('onGesture can change the deltas', async () => {
  const received: GestureData[] = []
  lenis = new Lenis({
    onGesture: (data, instance) => {
      expect(instance).toBeInstanceOf(Lenis)
      received.push(data)
      return { ...data, deltaY: data.deltaY / 3 }
    },
  })

  await wheel(content, { y: 300 })

  expect(received.map(({ deltaY, type }) => ({ deltaY, type }))).toEqual([
    { deltaY: 300, type: 'wheel' },
  ])
  expect(lenis.targetScroll).toBe(100)
})

test('onGesture that returns nothing only observes', async () => {
  lenis = new Lenis({ onGesture: () => undefined })

  await wheel(content, { y: 300 })

  expect(lenis.targetScroll).toBe(300)
})

test('a gesture Lenis scrolls with is not ignored', () => {
  const ignored = collectIgnored()

  content.dispatchEvent(wheelEvent({ deltaY: 100 }))

  expect(ignored).toEqual([false])
})

test.for([
  { name: 'a zoom', init: { deltaY: 100, ctrlKey: true } },
  { name: 'a sideways wheel on a vertical page', init: { deltaX: 100 } },
])('$name is ignored and left to the browser', ({ init }) => {
  const ignored = collectIgnored()
  const event = wheelEvent(init)

  content.dispatchEvent(event)

  expect(ignored).toEqual([true])
  expect(event.defaultPrevented).toBe(false)
  expect(lenis.targetScroll).toBe(0)
})

test('a gesture in a data-lenis-prevent element is ignored', () => {
  const ignored = collectIgnored()
  content.setAttribute('data-lenis-prevent', '')

  content.dispatchEvent(wheelEvent({ deltaY: 100 }))

  expect(ignored).toEqual([true])
  expect(lenis.targetScroll).toBe(0)
})

test('a gesture while locked is ignored', () => {
  const ignored = collectIgnored()
  lenis.lock()

  content.dispatchEvent(wheelEvent({ deltaY: 100 }))

  expect(ignored).toEqual([true])
})

test('data-lenis-prevent-* keeps only its own input native', () => {
  lenis = new Lenis({ touch: { smooth: true } })
  content.setAttribute('data-lenis-prevent-touch', '')

  touch(content, 'touchstart', 300)
  touch(content, 'touchmove', 200)
  expect(lenis.targetScroll).toBe(0)

  content.dispatchEvent(wheelEvent({ deltaY: 100 }))
  expect(lenis.targetScroll).toBe(100)
})

test('the multipliers scale wheel and touch', () => {
  lenis = new Lenis({
    wheel: { multiplier: 2 },
    touch: { smooth: true, multiplier: 3 },
  })

  content.dispatchEvent(wheelEvent({ deltaY: 100 }))
  expect(lenis.targetScroll).toBe(200)

  touch(content, 'touchstart', 300)
  // the touch took over from where the page is, at the top
  touch(content, 'touchmove', 290)
  expect(lenis.targetScroll).toBe(30)
})

test('an undefined option keeps its default', () => {
  lenis = new Lenis({ wheel: { smooth: undefined, multiplier: undefined } })

  content.dispatchEvent(wheelEvent({ deltaY: 100 }))

  expect(lenis.targetScroll).toBe(100)
})

test('touch.smooth: the page follows the finger, then glides on', async () => {
  lenis = new Lenis({ touch: { smooth: true, inertia: 1.7 } })

  touch(content, 'touchstart', 500)
  touch(content, 'touchmove', 480)
  await expect.poll(() => window.scrollY).toBe(20)
  // the glide comes from the velocity of the last frame
  const moved = new Promise((resolve) => lenis.on('scroll', resolve))
  touch(content, 'touchmove', 440)
  await moved

  touch(content, 'touchend', 440)

  expect(lenis.targetScroll).toBeGreaterThan(60)
  const target = lenis.targetScroll
  // each browser rounds a fractional position its own way
  await expect
    .poll(() => Math.abs(window.scrollY - target), { timeout: 5000 })
    .toBeLessThan(1)
})

test('touch.smooth: a tap stops the glide', async () => {
  lenis = new Lenis({ touch: { smooth: true } })
  const glide = lenis.scrollTo(3000, { duration: 2 })
  await expect.poll(() => window.scrollY).toBeGreaterThan(200)

  touch(content, 'touchstart', 300)

  expect(await glide).toBe(false)
  expect(lenis.isScrolling).toBe(false)
  const { scrollY } = window
  await wait(100)
  expect(window.scrollY).toBe(scrollY)
})

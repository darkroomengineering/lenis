import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import { userEvent } from 'vite-plus/test/browser'

import Lenis from '../index'
import type { LenisOptions } from '../index'
import { wheel } from './helpers'

// `cancelOnNativeScroll`: a native scroll during a Lenis animation stops the
// animation instead of being overwritten by its next frame (#528)

const instances: Lenis[] = []
let content: HTMLElement

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const linear = (t: number) => t

function createLenis(options: LenisOptions = {}) {
  const lenis = new Lenis({ autoRaf: true, ...options })
  instances.push(lenis)
  return lenis
}

// A 200px tall scroller with 2000px of content and a focusable child
function createScroller() {
  const element = document.createElement('div')
  element.style.cssText = 'width: 300px; height: 200px; overflow: hidden auto'
  element.innerHTML =
    '<div style="height: 2000px"><button type="button">inside</button></div>'
  return element
}

const keydown = (target: EventTarget, key: string) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  )

beforeEach(() => {
  content = document.createElement('div')
  content.style.height = '5000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  vi.restoreAllMocks()
  for (const lenis of instances.splice(0)) lenis.destroy()
  content.remove()
  history.replaceState(null, '', location.pathname + location.search)
})

test('off by default: the animation overwrites a native scroll, and no keydown listener is added', async () => {
  const addEventListener = vi.spyOn(window, 'addEventListener')
  const lenis = createLenis()
  expect(addEventListener.mock.calls.some(([type]) => type === 'keydown')).toBe(
    false
  )

  lenis.scrollTo(3000, { duration: 0.5, easing: linear })
  await expect.poll(() => window.scrollY).toBeGreaterThan(0)
  window.scrollTo(0, 100)

  await expect.poll(() => lenis.isScrolling, { timeout: 5000 }).toBe(false)
  expect(window.scrollY).toBe(3000)
})

test('window.scrollTo during a wheel glide wins', async () => {
  const lenis = createLenis({ cancelOnNativeScroll: true })

  await wheel(content, { y: 2000 })
  await expect.poll(() => window.scrollY).toBeGreaterThan(0)
  expect(lenis.isSmooth).toBe(true)

  window.scrollTo(0, 100)

  await expect.poll(() => lenis.isSmooth).toBe(false)
  await wait(300)
  expect(window.scrollY).toBe(100)
  expect(lenis.scroll).toBe(100)
  expect(lenis.targetScroll).toBe(100)
})

test('Home during a scrollTo wins', async () => {
  const lenis = createLenis({ cancelOnNativeScroll: true })

  lenis.scrollTo(3000, { duration: 1, easing: linear })
  await expect.poll(() => window.scrollY).toBeGreaterThan(200)

  await userEvent.keyboard('{Home}')

  await expect.poll(() => window.scrollY, { timeout: 5000 }).toBe(0)
  await wait(300)
  expect(window.scrollY).toBe(0)
  expect(lenis.isSmooth).toBe(false)
})

test('a wrapper instance ignores scroll keys from outside it', async () => {
  const scroller = createScroller()
  content.before(scroller)
  const lenis = createLenis({
    wrapper: scroller,
    content: scroller.firstElementChild as HTMLElement,
    cancelOnNativeScroll: true,
  })

  lenis.scrollTo(1000, { duration: 0.5, easing: linear })
  await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0)

  keydown(document.body, 'Home')
  keydown(content, 'End')
  expect(lenis.isSmooth).toBe(true)

  await expect.poll(() => scroller.scrollTop, { timeout: 5000 }).toBe(1000)

  // a key from inside the wrapper does scroll it
  lenis.scrollTo(0, { duration: 0.5, easing: linear })
  await expect.poll(() => lenis.isSmooth).toBe(true)
  keydown(scroller.querySelector('button')!, 'PageUp')
  expect(lenis.isSmooth).toBe(false)

  scroller.remove()
})

test('the window instance ignores scroll keys aimed at a nested scroller', async () => {
  const scroller = createScroller()
  const prevented = createScroller()
  prevented.style.overflow = 'hidden'
  prevented.setAttribute('data-lenis-prevent', '')
  const input = document.createElement('input')
  content.before(scroller, prevented, input)
  const lenis = createLenis({ cancelOnNativeScroll: true })

  lenis.scrollTo(2000, { duration: 0.5, easing: linear })
  await expect.poll(() => lenis.isSmooth).toBe(true)

  keydown(scroller.querySelector('button')!, 'PageDown')
  keydown(prevented.querySelector('button')!, 'PageDown')
  keydown(input, 'Home')
  const prevented2 = new KeyboardEvent('keydown', {
    key: 'Home',
    bubbles: true,
    cancelable: true,
  })
  prevented2.preventDefault()
  document.body.dispatchEvent(prevented2)
  keydown(document.body, 'ArrowLeft') // not this instance's axis
  expect(lenis.isSmooth).toBe(true)

  keydown(document.body, 'PageDown')
  expect(lenis.isSmooth).toBe(false)

  scroller.remove()
  prevented.remove()
  input.remove()
})

test('anchors: the hash jump does not cancel, and its timeout dies with the instance', async () => {
  const target = document.createElement('div')
  target.id = 'cancel-on-native-scroll-target'
  target.style.cssText = 'position: absolute; top: 3000px; height: 10px'
  const link = document.createElement('a')
  link.href = `#${target.id}`
  link.textContent = 'anchor'
  document.body.prepend(link)
  content.append(target)

  const setTimeoutSpy = vi.spyOn(window, 'setTimeout')
  const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout')
  const lenis = createLenis({
    anchors: { duration: 0.5, easing: linear },
    cancelOnNativeScroll: true,
  })

  link.click()
  expect(lenis.isSmooth).toBe(true)
  const index = setTimeoutSpy.mock.calls.findIndex(([, ms]) => ms === 300)
  expect(index).toBeGreaterThan(-1)
  const id = setTimeoutSpy.mock.results[index]!.value

  // a new scrollTo replaces the anchor jump it was waiting for
  lenis.scrollTo(2500, { duration: 0.5, easing: linear })
  expect(clearTimeoutSpy).toHaveBeenCalledWith(id)

  link.click()
  const second = setTimeoutSpy.mock.results.at(-1)!.value
  lenis.destroy()
  expect(clearTimeoutSpy).toHaveBeenCalledWith(second)
  await wait(400)

  link.remove()
})

test('anchors: the glide reaches the anchor', async () => {
  const target = document.createElement('div')
  target.id = 'cancel-on-native-scroll-glide'
  target.style.cssText = 'position: absolute; top: 3000px; height: 10px'
  const link = document.createElement('a')
  link.href = `#${target.id}`
  link.textContent = 'anchor'
  document.body.prepend(link)
  content.append(target)
  const lenis = createLenis({
    anchors: { duration: 0.5, easing: linear },
    cancelOnNativeScroll: true,
  })

  link.click()
  await expect.poll(() => lenis.isScrolling, { timeout: 5000 }).toBe(false)
  expect(Math.round(target.getBoundingClientRect().top)).toBe(0)

  link.remove()
})

test('a locked scrollTo is never cancelled', async () => {
  const lenis = createLenis({ cancelOnNativeScroll: true })

  lenis.scrollTo(3000, { duration: 0.5, easing: linear, lock: true })
  await expect.poll(() => window.scrollY).toBeGreaterThan(0)

  window.scrollTo(0, 100)
  keydown(document.body, 'Home')
  expect(lenis.isSmooth).toBe(true)

  await expect.poll(() => lenis.isLocked, { timeout: 5000 }).toBe(false)
  expect(window.scrollY).toBe(3000)
})

test('infinite: wrapping around the limit is not a native scroll', async () => {
  const lenis = createLenis({ infinite: true, cancelOnNativeScroll: true })
  const limit = lenis.limit

  lenis.scrollTo(limit - 100, { immediate: true })
  let completed = false
  lenis.scrollTo(limit + 300, {
    duration: 0.5,
    easing: linear,
    onComplete: () => {
      completed = true
    },
  })

  await expect.poll(() => completed, { timeout: 5000 }).toBe(true)
  expect(lenis.scroll).toBe(300)
  expect(window.scrollY).toBe(300)
})

test('smoothKeyboard: repeated keys keep adding up', async () => {
  const lenis = createLenis({
    cancelOnNativeScroll: true,
    smoothKeyboard: true,
  })
  for (let i = 0; i < 3; i++) {
    await userEvent.keyboard('{PageDown}')
    await wait(50)
  }
  await expect.poll(() => lenis.isScrolling, { timeout: 5000 }).toBe(false)
  expect(
    Math.abs(window.scrollY - lenis.dimensions.height * 0.875 * 3)
  ).toBeLessThan(2)
})

test('infinite: cancelling after a wrap reports the real velocity', async () => {
  const lenis = createLenis({ infinite: true, cancelOnNativeScroll: true })
  const { limit } = lenis

  lenis.scrollTo(limit - 100, { immediate: true })
  lenis.scrollTo(limit + 1500, { duration: 1, easing: linear })
  // past the limit, back at the top of the page
  await expect.poll(() => window.scrollY).toBeLessThan(limit / 2)

  const cancelled = new Promise<{ velocity: number; direction: number }>(
    (resolve) => {
      lenis.on('scroll', ({ isScrolling, velocity, direction }) => {
        if (isScrolling === 'native') resolve({ velocity, direction })
      })
    }
  )
  window.scrollTo(0, window.scrollY + 50)

  const { velocity, direction } = await cancelled
  expect(direction).toBe(1)
  expect(velocity).toBeLessThan(500)
})

test('keys that do not scroll the page keep the animation', async () => {
  const video = document.createElement('video')
  content.before(video)
  const lenis = createLenis({ cancelOnNativeScroll: true })
  // added to window after Lenis
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'End') event.preventDefault()
  }
  window.addEventListener('keydown', onKeyDown)

  lenis.scrollTo(2000, { duration: 0.5, easing: linear })
  await expect.poll(() => lenis.isSmooth).toBe(true)

  keydown(video, ' ')
  keydown(document.body, 'End')
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'PageDown', // switches tabs
      ctrlKey: true,
      bubbles: true,
    })
  )
  expect(lenis.isSmooth).toBe(true)
  await expect.poll(() => window.scrollY, { timeout: 5000 }).toBe(2000)

  window.removeEventListener('keydown', onKeyDown)
  video.remove()
})

test('a key the browser scrolls with is not a virtual scroll', async () => {
  const virtualScroll = vi.fn(() => false)
  const lenis = createLenis({ cancelOnNativeScroll: true, virtualScroll })
  const onVirtualScroll = vi.fn()
  lenis.on('virtual-scroll', onVirtualScroll)

  lenis.scrollTo(2000, { duration: 0.5, easing: linear })
  await expect.poll(() => window.scrollY).toBeGreaterThan(0)
  keydown(document.body, 'PageDown')

  expect(lenis.isSmooth).toBe(false)
  expect(lenis.targetScroll).toBe(window.scrollY)
  expect(virtualScroll).not.toHaveBeenCalled()
  expect(onVirtualScroll).not.toHaveBeenCalled()
})

// Real pages: what must stop a glide, and what must not

const onEachFrame = (callback: () => void) => {
  let id = requestAnimationFrame(function frame() {
    callback()
    id = requestAnimationFrame(frame)
  })
  onTestFinished(() => cancelAnimationFrame(id))
}

const glideTo = async (lenis: Lenis, target: number) => {
  lenis.scrollTo(target, { duration: 0.6, easing: linear })
  await expect.poll(() => window.scrollY).toBeGreaterThan(300)
  expect(lenis.isSmooth).toBe(true)
}

test('page: a header that collapses on scroll does not stop the glide', async () => {
  const header = document.createElement('div')
  header.style.cssText =
    'position: sticky; top: 0; height: 160px; transition: height 0.2s'
  content.before(header)
  onTestFinished(() => header.remove())
  const onScroll = () => {
    header.style.height = window.scrollY > 50 ? '60px' : '160px'
  }
  window.addEventListener('scroll', onScroll)
  onTestFinished(() => window.removeEventListener('scroll', onScroll))
  const lenis = createLenis({ cancelOnNativeScroll: true })

  await glideTo(lenis, 3000)
  await expect.poll(() => lenis.isScrolling, { timeout: 5000 }).toBe(false)
  expect(window.scrollY).toBe(3000)
})

test('page: an image that loads above the viewport does not stop the glide', async () => {
  const image = document.createElement('div')
  content.before(image)
  onTestFinished(() => image.remove())
  const lenis = createLenis({ cancelOnNativeScroll: true })

  await glideTo(lenis, 3000)
  image.style.height = '400px'
  await expect.poll(() => lenis.isScrolling, { timeout: 5000 }).toBe(false)
  expect(window.scrollY).toBe(3000)
})

test('page: the scroll anchoring of the page is back after a glide, or destroy', async () => {
  const { style } = document.documentElement
  style.setProperty('overflow-anchor', 'auto')
  onTestFinished(() => {
    style.removeProperty('overflow-anchor')
  })
  const initial = style.getPropertyValue('overflow-anchor') // '' in WebKit
  const lenis = createLenis({ cancelOnNativeScroll: true })

  await glideTo(lenis, 1000)
  await expect.poll(() => lenis.isScrolling, { timeout: 5000 }).toBe(false)
  expect(style.getPropertyValue('overflow-anchor')).toBe(initial)

  lenis.scrollTo(3000, { duration: 0.6, easing: linear })
  await expect.poll(() => window.scrollY).toBeGreaterThan(1100)
  lenis.destroy()
  expect(style.getPropertyValue('overflow-anchor')).toBe(initial)
})

test('page: a measure that scrolls to the top and back does not stop the glide', async () => {
  const lenis = createLenis({ cancelOnNativeScroll: true })

  await glideTo(lenis, 3000)
  // what ScrollTrigger.refresh() does
  const { scrollY } = window
  window.scrollTo(0, 0)
  window.scrollTo(0, scrollY)

  await expect.poll(() => lenis.isScrolling, { timeout: 5000 }).toBe(false)
  expect(window.scrollY).toBe(3000)
})

test('page: lenis.scrollTo right after a restored position reaches its target', async () => {
  const lenis = createLenis({ cancelOnNativeScroll: true })

  // a router restores the position, then the page scrolls to a section
  window.scrollTo(0, 500)
  lenis.scrollTo(3000, { duration: 0.6, easing: linear })

  await expect.poll(() => window.scrollY, { timeout: 5000 }).toBe(3000)
  expect(lenis.isScrolling).toBe(false)
})

test('page: a script that scrolls in its own frame loop wins', async () => {
  let scrollNow = false
  // runs before Lenis in every frame
  onEachFrame(() => {
    if (scrollNow) window.scrollTo(0, 100)
    scrollNow = false
  })
  const lenis = createLenis({ cancelOnNativeScroll: true })

  await glideTo(lenis, 3000)
  scrollNow = true
  await expect.poll(() => lenis.isSmooth).toBe(false)
  await wait(200)
  expect(window.scrollY).toBe(100)
})

test('page: focus on a field off screen wins', async () => {
  const field = document.createElement('input')
  field.style.cssText = 'position: absolute; top: 4000px; left: 0'
  content.append(field)

  // where the browser alone puts it: each one aligns it in its own way
  field.focus()
  await wait(200)
  const focused = window.scrollY
  expect(focused).toBeGreaterThan(2000)
  field.blur()
  window.scrollTo(0, 0)
  await wait(100)

  const lenis = createLenis({ cancelOnNativeScroll: true })
  await glideTo(lenis, 2000)
  field.focus()

  await expect.poll(() => lenis.isSmooth).toBe(false)
  await wait(200)
  expect(Math.abs(window.scrollY - focused)).toBeLessThan(1)
})

test('page: the wheel does not fight an autoscroll', async () => {
  const lenis = createLenis({ cancelOnNativeScroll: true })
  lenis.scrollTo(4000, { immediate: true })
  await wait(100)

  // middle-click autoscroll moves the page a little on every frame, here up
  onEachFrame(() => window.scrollBy(0, -6))
  const positions: number[] = []
  onEachFrame(() => positions.push(window.scrollY))
  await wait(100)
  for (let i = 0; i < 6; i++) {
    content.dispatchEvent(
      new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true })
    )
    await wait(50)
  }

  const last = positions.at(-1)!
  expect(last).toBeGreaterThan(0)
  expect(last).toBeLessThan(positions[0]! - 100)
  // never pushed back down
  expect(positions).toEqual(positions.toSorted((a, b) => b - a))
})

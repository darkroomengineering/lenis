import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import Lenis from '../index'
import { androidFling, glide, VelocityTracker } from '../src/inertia'

let lenis: Lenis | undefined
let content: HTMLElement

beforeEach(() => {
  content = document.createElement('div')
  content.style.height = '20000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  // @ts-expect-error: back to the browser's own user agent
  delete navigator.userAgent
  lenis?.destroy()
  lenis = undefined
  content.remove()
})

const frame = () =>
  new Promise<number>((resolve) => requestAnimationFrame(resolve))

// Lenis reads `clientY` from the event itself when it has no `targetTouches`,
// so a MouseEvent named like a touch event works in every browser, with or
// without touch support.
function touch(
  type: 'touchstart' | 'touchmove' | 'touchend',
  clientY: number,
  cancelable = true
) {
  const event = new MouseEvent(type, {
    clientX: 100,
    clientY,
    bubbles: true,
    cancelable,
  })
  content.dispatchEvent(event)
  return event
}

/** A finger that moves up by `step` px each frame, `count` times: the page scrolls down */
async function drag(from: number, step: number, count: number) {
  const tracker = new VelocityTracker()
  let y = from
  tracker.reset(touch('touchstart', y).timeStamp)
  for (let i = 0; i < count; i++) {
    await frame()
    y -= step
    tracker.add(step, touch('touchmove', y).timeStamp)
  }
  return { y, tracker }
}

test('the page follows the finger 1:1', async () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true })

  await drag(600, 20, 10)
  await frame()

  expect(lenis.targetScroll).toBe(200)
  expect(window.scrollY).toBe(200)
})

test('a flick glides on the iOS deceleration curve', async () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true })

  const { y, tracker } = await drag(600, 20, 8)
  const release = touch('touchend', y)
  const fling = glide(tracker.release(release.timeStamp), 0.998)!

  // about 1.2px/ms: UIScrollView would go about 600px further
  expect(fling.distance).toBeGreaterThan(300)
  expect(lenis.targetScroll).toBeCloseTo(160 + fling.distance, 6)

  // the speed after 500ms is 0.998^500 = 37% of the release speed, so the
  // glide has covered 63% of its distance
  const start = performance.now()
  await new Promise((resolve) => setTimeout(resolve, 500))
  const elapsed = (await frame()) - start
  const expected = 160 + (fling.distance * (1 - 0.998 ** elapsed)) / 0.99
  expect(Math.abs(window.scrollY - expected)).toBeLessThan(40)

  // within a pixel: browsers round scrollY differently (Firefox keeps fractions)
  await expect
    .poll(() => Math.abs(window.scrollY - lenis!.targetScroll), {
      timeout: 6000,
    })
    .toBeLessThan(1)
  await expect.poll(() => lenis?.isScrolling, { timeout: 2000 }).toBe(false)
})

test("on Android, a flick flings on Android's own curve", async () => {
  Object.defineProperty(navigator, 'userAgent', {
    value: 'Mozilla/5.0 (Linux; Android 16; Pixel 9a) Chrome/158.0 Mobile',
    configurable: true,
  })
  lenis = new Lenis({ autoRaf: true, syncTouch: true })

  const { y, tracker } = await drag(600, 20, 8)
  const release = touch('touchend', y)
  const fling = androidFling(tracker.release(release.timeStamp, 'android'))!

  // about 1.2px/ms: Android goes about 270px further in 0.6s, iOS would go 600px
  expect(fling.distance).toBeGreaterThan(120)
  expect(fling.distance).toBeLessThan(500)
  expect(lenis.targetScroll).toBeCloseTo(160 + fling.distance, 6)

  // within a pixel: browsers round scrollY differently (Firefox keeps fractions)
  await expect
    .poll(() => Math.abs(window.scrollY - lenis!.targetScroll), {
      timeout: 3000,
    })
    .toBeLessThan(1)
  await expect.poll(() => lenis?.isScrolling, { timeout: 2000 }).toBe(false)
})

test('a finger that rests before lifting leaves the page where it is', async () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true })

  const { y } = await drag(600, 20, 8)
  await new Promise((resolve) => setTimeout(resolve, 120))
  touch('touchend', y)
  await new Promise((resolve) => setTimeout(resolve, 200))

  expect(lenis.targetScroll).toBe(160)
  expect(window.scrollY).toBe(160)
})

test('a slow drag does not glide', async () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true })

  // 2px a frame is under 0.25px/ms at any refresh rate up to 120Hz
  const { y } = await drag(600, 2, 10)
  touch('touchend', y)
  await new Promise((resolve) => setTimeout(resolve, 200))

  expect(lenis.targetScroll).toBe(20)
  expect(window.scrollY).toBe(20)
})

test('the glide stops at the end of the page', async () => {
  content.style.height = `${window.innerHeight + 300}px`
  lenis = new Lenis({ autoRaf: true, syncTouch: true })

  const { y } = await drag(600, 20, 8)
  touch('touchend', y)

  expect(lenis.targetScroll).toBe(300)
  await expect.poll(() => window.scrollY, { timeout: 3000 }).toBe(300)
  await expect.poll(() => lenis?.isScrolling, { timeout: 3000 }).toBe(false)
})

test('syncTouchLerp and touchInertiaExponent keep their own inertia', async () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true, touchInertiaExponent: 1 })

  const { y } = await drag(600, 20, 8)
  await frame()
  touch('touchend', y)

  // one more frame of travel (velocity ** 1), not a 600px glide
  expect(lenis.targetScroll).toBeLessThanOrEqual(160 + 40)
})

test('a pull from the top of the page is left to the browser', async () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true })

  // pull to refresh, the rubber band on iOS
  touch('touchstart', 300)
  expect(touch('touchmove', 320).defaultPrevented).toBe(false)
  // the browser pans for the rest of the touch, even back up
  expect(touch('touchmove', 280).defaultPrevented).toBe(false)
  touch('touchend', 280)

  // the next touch scrolls down: Lenis takes it
  touch('touchstart', 300)
  expect(touch('touchmove', 280).defaultPrevented).toBe(true)
  touch('touchend', 280)
})

test('a pull past the bottom of the page stays with Lenis', async () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true })
  lenis.scrollTo(lenis.limit, { immediate: true })

  // no pull to refresh down there, and the rubber band would move the page
  // without Lenis
  touch('touchstart', 300)
  expect(touch('touchmove', 280).defaultPrevented).toBe(true)
  expect(touch('touchmove', 260).defaultPrevented).toBe(true)
  touch('touchend', 260)

  expect(lenis.scroll).toBe(lenis.limit)
})

test('at the bottom, a page that grew since it was measured still scrolls', async () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true })
  lenis.scrollTo(lenis.limit, { immediate: true })
  const limit = lenis.limit

  // taller, and touched before the resize observer has reported it
  content.style.height = '21000px'
  touch('touchstart', 300)
  expect(touch('touchmove', 280).defaultPrevented).toBe(true)

  expect(lenis.limit).toBe(limit + 1000)
  expect(lenis.targetScroll).toBe(limit + 20)
})

test('with syncTouch off, a touch at the bottom does not measure the page', () => {
  lenis = new Lenis({ autoRaf: true })
  lenis.scrollTo(lenis.limit, { immediate: true })
  const resize = vi.spyOn(lenis.dimensions, 'resize')

  touch('touchstart', 300)
  expect(touch('touchmove', 280).defaultPrevented).toBe(false)
  touch('touchend', 280)

  expect(resize).not.toHaveBeenCalled()
})

test('on a page too short to scroll, only the pull from the top is left to the browser', () => {
  content.style.height = '10px'
  lenis = new Lenis({ autoRaf: true, syncTouch: true })
  expect(lenis.limit).toBe(0)

  // up, past the bottom: the top and the bottom are the same place here, and
  // this is still the bottom's side
  touch('touchstart', 300)
  expect(touch('touchmove', 280).defaultPrevented).toBe(true)
  expect(touch('touchmove', 260).defaultPrevented).toBe(true)
  touch('touchend', 260)

  // down: pull to refresh
  touch('touchstart', 300)
  expect(touch('touchmove', 320).defaultPrevented).toBe(false)
  expect(touch('touchmove', 340).defaultPrevented).toBe(false)
  touch('touchend', 340)
})

test('at the top, a first move that jitters the other way does not give the touch away', async () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true })

  touch('touchstart', 300)
  // 2px down, like a pull: too small to tell, left alone
  expect(touch('touchmove', 302).defaultPrevented).toBe(false)
  expect(lenis.targetScroll).toBe(0)
  // then up: a scroll down, Lenis takes it from where the touch started
  expect(touch('touchmove', 280).defaultPrevented).toBe(true)
  expect(lenis.targetScroll).toBe(20)
  expect(touch('touchmove', 260).defaultPrevented).toBe(true)
  await frame()
  await frame()
  expect(window.scrollY).toBe(40)
  touch('touchend', 260)
})

test('at the top, a slow drag into the page is taken on its first move', async () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true })

  touch('touchstart', 300)
  // 1px up, a scroll down: left alone, the browser would start its own pan
  expect(touch('touchmove', 299).defaultPrevented).toBe(true)
  expect(lenis.targetScroll).toBe(1)
  expect(touch('touchmove', 297).defaultPrevented).toBe(true)
  await frame()
  await frame()
  expect(window.scrollY).toBe(3)
  touch('touchend', 297)
})

test('a touch lifted before it went either way is left alone', () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true })

  touch('touchstart', 300)
  expect(touch('touchmove', 302).defaultPrevented).toBe(false)
  // not prevented: the click that follows a tap still fires
  expect(touch('touchend', 302).defaultPrevented).toBe(false)
  expect(lenis.targetScroll).toBe(0)
})

test("a touchmove that cannot be cancelled is the browser's pan", async () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true })
  window.scrollTo(0, 1000)
  await frame()

  touch('touchstart', 300)
  touch('touchmove', 280, false)
  touch('touchmove', 260, false)
  // Lenis does not scroll on top of the browser, and does not fling
  expect(lenis.targetScroll).toBe(1000)
  touch('touchend', 260)
  await frame()
  expect(lenis.targetScroll).toBe(1000)
})

test('with overscroll: false, Lenis keeps the pull from the top', () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true, overscroll: false })

  touch('touchstart', 300)
  expect(touch('touchmove', 320).defaultPrevented).toBe(true)
  touch('touchend', 320)
})

test('the velocity tracker weighs the moves before the last one', () => {
  const tracker = new VelocityTracker()
  tracker.reset(0)
  for (let i = 1; i <= 6; i++) tracker.add(32, i * 16)
  // a steady finger: its speed
  expect(tracker.release(96)).toBeCloseTo(2, 9)

  // the finger slows down as it lifts: the last speed counts for 3%
  tracker.add(8, 112)
  expect(tracker.release(112)).toBeCloseTo(0.97 * 2 + 0.03 * 0.5, 9)
  // and after 40ms without a move, it has stopped
  expect(tracker.release(153)).toBe(0)
})

test('two moves at the same time do not turn the Android fling around', () => {
  // a coarse clock: the second and third samples carry one timeStamp. A
  // parabola through them has a vertical step in it, and came out at -4 px/ms
  const tracker = new VelocityTracker()
  tracker.reset(0)
  tracker.add(20.1, 16.3)
  tracker.add(10.6, 16.3)
  // one position at 16.3ms: 30.7px in 16.3ms
  expect(tracker.release(16.3, 'android')).toBeCloseTo(30.7 / 16.3, 9)
  expect(tracker.release(16.3, 'ios')).toBeCloseTo(30.7 / 16.3, 9)

  // and times a rounding error apart, which no equality check catches
  const close = new VelocityTracker()
  close.reset(0)
  close.add(20.1, 16.3)
  close.add(10.6, 16.3 + 1e-9)
  const velocity = close.release(16.3 + 1e-9, 'android')
  expect(velocity).toBeGreaterThan(0)
  expect(velocity).toBeLessThan(4)

  // a first move without a touchstart before it is the first sample
  const bare = new VelocityTracker()
  bare.add(10, 5)
  bare.add(10, 10)
  expect(bare.release(10, 'android')).toBeCloseTo(2, 9)
})

test('the glide is the same curve at any frame rate', () => {
  const fling = glide(2, 0.998)!
  // v / -ln(rate), less the last 0.01px/ms
  expect(fling.distance).toBeCloseTo(1.99 / -Math.log(0.998), 9)
  for (const ms of [16, 100, 500, 1500]) {
    expect(
      fling.easing(ms / 1000 / fling.duration) * fling.distance
    ).toBeCloseTo((2 * (0.998 ** ms - 1)) / Math.log(0.998), 9)
  }
  // cut short by the limit: it arrives there still at speed
  expect(glide(2, 0.998, 100)!.distance).toBe(100)
  expect(glide(2, 0.998, 0)).toBeUndefined()
})

test('Android reads the release velocity from a parabola through the last 100ms', () => {
  const steady = new VelocityTracker()
  const slowing = new VelocityTracker()
  steady.reset(0)
  slowing.reset(0)
  for (let t = 8; t <= 120; t += 8) {
    steady.add(16, t)
    // x = 2t − 0.005t²: the speed is 2 − 0.01t
    slowing.add(2 * 8 - 0.005 * (t ** 2 - (t - 8) ** 2), t)
  }
  expect(steady.release(120, 'android')).toBeCloseTo(2, 9)
  expect(slowing.release(120, 'android')).toBeCloseTo(2 - 0.01 * 120, 9)

  // a pause longer than 40ms forgets what came before it
  steady.add(1, 170)
  steady.add(1, 180)
  expect(steady.release(180, 'android')).toBeCloseTo(0.1, 9)
})

test('the Android fling is its Scroller: distance, duration and spline', () => {
  // 1820px/s: about 550px in 863ms, 4000px/s: about 2157px in 1541ms
  const fling = androidFling(1.82)!
  expect(Math.round(fling.distance)).toBe(550)
  expect(Math.round(fling.duration * 1000)).toBe(863)
  expect(Math.round(androidFling(-4)!.distance)).toBe(-2157)
  expect(Math.round(androidFling(-4)!.duration * 1000)).toBe(1541)
  // it leaves at the release velocity
  expect(
    (fling.easing(1e-4) * fling.distance) / (1e-4 * fling.duration * 1000)
  ).toBeCloseTo(1.82, 2)
  expect(fling.easing(1)).toBeCloseTo(1, 6)

  // cut short by the limit: the same curve, stopped there
  const cut = androidFling(1.82, 200)!
  expect(cut.distance).toBe(200)
  expect(cut.easing(0.5) * 200).toBeCloseTo(
    fling.easing((0.5 * cut.duration) / fling.duration) * fling.distance,
    2
  )
  // under 50px/s there is no fling, and 8000px/s is the cap
  expect(androidFling(0.04)).toBeUndefined()
  expect(androidFling(20)!.distance).toBe(androidFling(8)!.distance)
})

// On iOS before 27, a write of 0 from less than Safari's top inset away does
// not move the page: it reads 0 and the screen stays short of the top.
test('the top of the page is written as a position past it', async () => {
  window.scrollTo(0, 300)
  lenis = new Lenis({ autoRaf: true, syncTouch: true })

  const tops: number[] = []
  const scrollTo = window.scrollTo.bind(window)
  window.scrollTo = ((options: ScrollToOptions) => {
    tops.push(options.top as number)
    scrollTo(options)
  }) as typeof window.scrollTo

  try {
    lenis.scrollTo(100, { immediate: true })
    lenis.scrollTo(0, { immediate: true })
    // once there, not again: a second write can leave iOS 27 resting on -1
    lenis.scrollTo(0.5, { immediate: true })
    lenis.scrollTo(0, { immediate: true })
    lenis.scrollTo(100, { immediate: true })
    lenis.scrollTo(0, { immediate: true })
  } finally {
    window.scrollTo = scrollTo
  }

  expect(tops).toEqual([100, -1, 100, -1])
  expect(window.scrollY).toBe(0)
  expect(lenis.scroll).toBe(0)
})

test('a position past the top that reads back is the top', () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true })

  const scrollY = vi.spyOn(window, 'scrollY', 'get')
  try {
    // what iOS reads for a frame or two after that write
    scrollY.mockReturnValue(-1)
    expect(lenis.actualScroll).toBe(0)

    // Safari's rubber band is still read as it is
    scrollY.mockReturnValue(-40)
    expect(lenis.actualScroll).toBe(-40)
  } finally {
    scrollY.mockRestore()
  }
})

test('a position past the top is only the top for the window', () => {
  const wrapper = document.createElement('div')
  document.body.append(wrapper)
  lenis = new Lenis({ wrapper, content })
  // an element stretched past its top by the browser's rubber band
  vi.spyOn(wrapper, 'scrollTop', 'get').mockReturnValue(-0.5)

  expect(lenis.actualScroll).toBe(-0.5)

  wrapper.remove()
})

test('the top is written again when the page left it by itself', async () => {
  lenis = new Lenis({ autoRaf: true, syncTouch: true })
  lenis.scrollTo(0, { immediate: true })

  // a scroll Lenis did not write
  window.scrollTo(0, 300)
  await frame()
  await frame()

  lenis.scrollTo(0, { immediate: true })
  expect(window.scrollY).toBe(0)
  expect(lenis.scroll).toBe(0)
})

test('the top write reported back is not taken for a native scroll', async () => {
  window.scrollTo(0, 300)
  lenis = new Lenis({ autoRaf: true, syncTouch: true })
  lenis.scrollTo(0, { immediate: true })

  // iOS reports that write twice, the second time after Lenis has stopped
  // waiting for it
  await frame()
  await frame()
  window.dispatchEvent(new Event('scroll'))

  expect(lenis.isScrolling).toBe(false)
})

import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../index'

const root = document.documentElement

let lenis: Lenis
let wrapper: HTMLElement
let target: HTMLElement

beforeEach(() => {
  wrapper = document.createElement('div')
  const content = document.createElement('div')
  content.style.cssText = 'position: relative; width: 5000px; height: 5000px'
  target = document.createElement('div')
  target.style.cssText =
    'position: absolute; top: 2000px; left: 2500px; width: 100px; height: 100px'
  content.append(target)
  wrapper.append(content)
  document.body.style.margin = '0'
  document.body.append(wrapper)
  window.scrollTo(0, 0)
})

afterEach(() => {
  lenis.destroy()
  wrapper.remove()
  root.style.removeProperty('scroll-padding')
  window.scrollTo(0, 0)
})

test.for(['10%', '80px'])(
  'scrollTo an element on the page respects scroll-padding: %s',
  (padding) => {
    root.style.setProperty('scroll-padding', padding)
    target.scrollIntoView({ block: 'start' })
    const native = window.scrollY
    window.scrollTo(0, 0)
    lenis = new Lenis()

    lenis.scrollTo(target, { immediate: true })

    expect(native).toBeLessThan(2000)
    // the browser may round to a full pixel
    expect(Math.abs(window.scrollY - native)).toBeLessThanOrEqual(1)
  }
)

// width and height differ, so a mix-up of the axes gives a wrong position
test.for([
  { orientation: 'vertical', expected: 1960 },
  { orientation: 'horizontal', expected: 2470 },
] as const)(
  '$orientation: a percentage scroll-padding is relative to the wrapper',
  ({ orientation, expected }) => {
    wrapper.style.cssText =
      'width: 300px; height: 400px; overflow: hidden; scroll-padding: 10%'
    lenis = new Lenis({ wrapper, orientation })

    lenis.scrollTo(target, { immediate: true })

    expect(
      orientation === 'vertical' ? wrapper.scrollTop : wrapper.scrollLeft
    ).toBe(expected)
  }
)

import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../index'

let lenis: Lenis
let wrapper: HTMLElement
let target: HTMLElement

beforeEach(() => {
  wrapper = document.createElement('div')
  // left and top differ, so a mix-up of the axes gives a wrong position
  wrapper.style.cssText =
    'position: fixed; top: 30px; left: 40px; width: 300px; height: 300px; overflow: auto; border: solid; border-width: 20px 0 0 10px'
  const content = document.createElement('div')
  content.style.cssText = 'position: relative; width: 3000px; height: 3000px'
  target = document.createElement('div')
  target.style.cssText =
    'position: absolute; top: 1000px; left: 1500px; width: 100px; height: 100px'
  content.append(target)
  wrapper.append(content)
  document.body.append(wrapper)
})

afterEach(() => {
  lenis.destroy()
  wrapper.remove()
})

test.for(['vertical', 'horizontal'] as const)(
  '%s: scrollTo an element in a wrapper with a border lands where the browser does',
  (orientation) => {
    const position = () =>
      orientation === 'vertical' ? wrapper.scrollTop : wrapper.scrollLeft
    target.scrollIntoView({ block: 'start', inline: 'start' })
    const native = position()
    wrapper.scrollTo(0, 0)
    lenis = new Lenis({ wrapper, orientation })

    lenis.scrollTo(target, { immediate: true })

    expect(native).toBeGreaterThan(0)
    expect(position()).toBe(native)
  }
)

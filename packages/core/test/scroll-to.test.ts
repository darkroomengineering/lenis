import { afterEach, beforeEach, expect, test } from 'vitest'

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

test.for([
  'vertical',
  'horizontal',
] as const)('%s: scrollTo an element in a wrapper with a border lands where the browser does', (orientation) => {
  const position = () =>
    orientation === 'vertical' ? wrapper.scrollTop : wrapper.scrollLeft
  target.scrollIntoView({ block: 'start', inline: 'start' })
  const native = position()
  wrapper.scrollTo(0, 0)
  lenis = new Lenis({ wrapper, orientation })

  lenis.scrollTo(target, { immediate: true })

  expect(native).toBeGreaterThan(0)
  expect(position()).toBe(native)
})

test('scrollTo a selector that starts with an id', () => {
  wrapper.id = 'section'
  target.className = 'target'
  target.scrollIntoView({ block: 'start' })
  const native = wrapper.scrollTop
  wrapper.scrollTo(0, 0)
  lenis = new Lenis({ wrapper })

  lenis.scrollTo('#section .target', { immediate: true })

  expect(native).toBeGreaterThan(0)
  expect(wrapper.scrollTop).toBe(native)
})

test('scrollTo an id that is missing and not a valid selector does not throw', () => {
  lenis = new Lenis({ wrapper })

  expect(() => lenis.scrollTo('#100%', { immediate: true })).not.toThrow()
  expect(wrapper.scrollTop).toBe(0)
})

test('an immediate scrollTo calls onStart before it moves, then onComplete', () => {
  lenis = new Lenis({ wrapper })
  const calls: [string, number][] = []

  lenis.scrollTo(500, {
    immediate: true,
    onStart: () => calls.push(['start', wrapper.scrollTop]),
    onComplete: () => calls.push(['complete', wrapper.scrollTop]),
  })

  expect(calls).toEqual([
    ['start', 0],
    ['complete', 500],
  ])
})

test('an immediate scrollTo on both axes calls onStart once, before either moves', () => {
  lenis = new Lenis({ wrapper, orientation: 'both' })
  const calls: [string, number, number][] = []
  const log = (name: string) =>
    calls.push([name, wrapper.scrollLeft, wrapper.scrollTop])

  lenis.scrollTo(
    { x: 400, y: 500 },
    {
      immediate: true,
      onStart: () => log('start'),
      onComplete: () => log('complete'),
    }
  )

  expect(calls).toEqual([
    ['start', 0, 0],
    ['complete', 400, 500],
  ])
})

import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../index'
import { wheel } from './helpers'

// With content no taller than the viewport `limit` is 0, so there is nothing to
// wrap `scroll` around. It used to be NaN, which `scrollTo` then copied into
// the animation

let lenis: Lenis
let content: HTMLElement

beforeEach(() => {
  content = document.createElement('div')
  content.style.height = '10px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)

  lenis = new Lenis({ infinite: true })
  lenis.raf(1000)
  expect(lenis.limit).toBe(0)
})

afterEach(() => {
  lenis.destroy()
  content.remove()
})

test('scroll is 0 when there is nothing to scroll', () => {
  expect(lenis.scroll).toBe(0)
})

test('scrollTo completes when there is nothing to scroll', () => {
  let completed = 0

  lenis.scrollTo(500, { onComplete: () => completed++ })
  for (let time = 1100; time <= 5000; time += 100) lenis.raf(time)

  expect(completed).toBe(1)
  expect(lenis.isScrolling).toBe(false)
})

test('scrolls once the content has grown, after a scrollTo with nothing to scroll', async () => {
  lenis.scrollTo('top')
  for (let time = 1100; time <= 5000; time += 100) lenis.raf(time)

  content.style.height = '5000px'
  // what the resize observer does
  lenis.dimensions.resize()
  await wheel(content, { y: 300 })
  for (let time = 5100; time <= 9000; time += 100) lenis.raf(time)

  expect(window.scrollY).toBe(300)
  expect(lenis.scroll).toBe(300)
})

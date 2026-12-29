import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../index'

let lenis: Lenis
let content: HTMLElement

beforeEach(() => {
  content = document.createElement('div')
  content.style.height = '5000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
  lenis = new Lenis({ autoRaf: true })
})

afterEach(() => {
  lenis.destroy()
  content.remove()
})

test('a scroll started in onComplete: scrollend comes once, at the end', async () => {
  const ends: number[] = []
  const onScrollEnd = (event: Event) => {
    if (event instanceof CustomEvent) ends.push(window.scrollY)
  }
  window.addEventListener('scrollend', onScrollEnd)

  try {
    lenis.scrollTo(300, {
      duration: 0.1,
      onComplete: () => lenis.scrollTo(900, { duration: 0.2 }),
    })
    await expect.poll(() => ends).toContain(900)

    expect(ends).toEqual([900])
  } finally {
    window.removeEventListener('scrollend', onScrollEnd)
  }
})

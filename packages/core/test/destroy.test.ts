import { afterEach, beforeEach, expect, test } from 'vitest'

// Lenis sees an overflow change through the transition of this stylesheet
import '../lenis.css'
import Lenis from '../index'

const root = document.documentElement

let content: HTMLElement
const instances: Lenis[] = []

function createLenis() {
  const lenis = new Lenis()
  instances.push(lenis)
  return lenis
}

const transitionEnd = () =>
  new Promise((resolve) =>
    root.addEventListener('transitionend', resolve, { once: true })
  )

beforeEach(() => {
  content = document.createElement('div')
  content.style.height = '5000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  for (const lenis of instances.splice(0)) lenis.destroy()
  root.style.removeProperty('overflow')
  root.style.removeProperty('overflow-x')
  content.remove()
})

test('a destroyed instance ignores overflow changes once a new one takes over', async () => {
  const old = createLenis()
  old.destroy()
  const lenis = createLenis()

  root.style.setProperty('overflow', 'hidden')
  await expect.poll(() => lenis.isScrollable).toBe(false)
  expect(old.isScrollable).toBe(true)

  root.style.removeProperty('overflow')
  await expect.poll(() => lenis.isScrollable).toBe(true)
  expect(old.isScrollable).toBe(true)
})

test('a destroyed instance does not rewrite the classes of the live one', async () => {
  // The first instance is destroyed while the root can't scroll, so its state
  // says so.
  const old = createLenis()
  root.style.setProperty('overflow', 'hidden')
  await expect.poll(() => old.isScrollable).toBe(false)
  old.destroy()
  root.style.removeProperty('overflow')

  const lenis = createLenis()
  lenis.scrollTo(2000, { duration: 5, easing: (t) => t })
  await expect.poll(() => lenis.isSmooth).toBe(true)

  // The root is still scrollable on y, so the live instance has nothing to do.
  const ended = transitionEnd()
  root.style.setProperty('overflow-x', 'hidden')
  await ended

  expect(lenis.isSmooth).toBe(true)
  expect(root.classList.contains('lenis-smooth')).toBe(true)
})

import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

// autoToggle needs the overflow transition that this stylesheet defines
import '../lenis.css'
import Lenis from '../index'

const root = document.documentElement

let content: HTMLElement
const instances: Lenis[] = []

function createLenis() {
  const lenis = new Lenis({ autoToggle: true, autoRaf: true })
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
  await expect.poll(() => lenis.isStopped).toBe(true)
  expect(old.isStopped).toBe(false)

  root.style.removeProperty('overflow')
  await expect.poll(() => lenis.isStopped).toBe(false)
  expect(old.isStopped).toBe(false)
})

test('a destroyed instance does not rewrite the classes of the live one', async () => {
  // The first instance is destroyed while stopped, so its state says stopped.
  const old = createLenis()
  old.stop()
  await expect.poll(() => old.isStopped).toBe(true)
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

test('an older instance cannot overwrite the new root classes', () => {
  const old = new Lenis()
  const current = new Lenis()
  instances.push(old, current)
  current.stop()

  old.lock()

  expect(root.classList.contains('lenis-locked')).toBe(false)
  expect(getComputedStyle(root).overflowY).toBe('clip')
})

test('destroying an older instance keeps the new root stopped', () => {
  const old = new Lenis()
  const current = new Lenis()
  instances.push(old, current)
  current.stop()

  old.destroy()

  expect(Lenis.get(root)).toBe(current)
  expect(root.classList.contains('lenis-stopped')).toBe(true)
  expect(getComputedStyle(root).overflowY).toBe('clip')

  current.destroy()
  expect(root.classList.contains('lenis')).toBe(false)
  expect(root.classList.contains('lenis-stopped')).toBe(false)
})

test('the older instance still cleans up its classes if the newer one left first', () => {
  const old = new Lenis()
  const current = new Lenis()
  instances.push(old, current)
  current.destroy()

  old.stop()
  expect(root.classList.contains('lenis-stopped')).toBe(true)

  old.destroy()
  expect(root.classList.contains('lenis-stopped')).toBe(false)
})

test('destroy() stops a running scroll when raf() is still called', () => {
  const lenis = new Lenis()
  instances.push(lenis)
  lenis.scrollTo(2000, { duration: 1, easing: (t) => t })
  lenis.raf(1000)
  lenis.raf(1500)
  expect(window.scrollY).toBe(1000)

  lenis.destroy()
  lenis.raf(2000)

  expect(window.scrollY).toBe(1000)
  expect(root.classList.contains('lenis')).toBe(false)
})

test('destroy() from a scroll callback stops a running scroll', async () => {
  const lenis = createLenis()
  let destroyedAt = 0
  lenis.on('scroll', () => {
    if (lenis.scroll < 200 || destroyedAt) return
    lenis.destroy()
    destroyedAt = window.scrollY
  })

  lenis.scrollTo(2000, { duration: 0.5, easing: (t) => t })
  await expect.poll(() => destroyedAt).toBeGreaterThan(0)
  await new Promise((resolve) => setTimeout(resolve, 200))

  expect(window.scrollY).toBe(destroyedAt)
})

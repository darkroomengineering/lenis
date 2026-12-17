import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../index'

let lenis: Lenis | undefined
let content: HTMLElement

beforeEach(() => {
  content = document.createElement('div')
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  lenis?.destroy()
  lenis = undefined
  content.remove()
  window.scrollTo(0, 0)
})

function setup(id: string, href: string) {
  const link = document.createElement('a')
  link.href = href
  link.textContent = 'jump'
  link.style.position = 'fixed'
  link.style.top = '0'
  const spacer = document.createElement('div')
  spacer.style.height = '2000px'
  const target = document.createElement('div')
  target.id = id
  target.textContent = 'target'
  const tail = document.createElement('div')
  tail.style.height = '2000px'
  content.append(link, spacer, target, tail)
  return link
}

test('anchor with a raw % in the hash does not throw and scrolls', async () => {
  const link = setup('100%', '#100%')
  const errors: string[] = []
  const onError = (event: ErrorEvent) => errors.push(event.message)
  window.addEventListener('error', onError)
  let completed = false
  lenis = new Lenis({
    autoRaf: true,
    anchors: { immediate: true, onComplete: () => (completed = true) },
  })

  link.click()

  await expect.poll(() => completed, { timeout: 3000 }).toBe(true)
  window.removeEventListener('error', onError)
  expect(errors).toEqual([])
  await expect.poll(() => window.scrollY, { timeout: 3000 }).toBe(2000)
})

test('anchor with an encoded special-char hash still resolves', async () => {
  const link = setup('footnote-†', '#footnote-%E2%80%A0')
  let completed = false
  lenis = new Lenis({
    autoRaf: true,
    anchors: { immediate: true, onComplete: () => (completed = true) },
  })

  link.click()

  await expect.poll(() => completed, { timeout: 3000 }).toBe(true)
  await expect.poll(() => window.scrollY, { timeout: 3000 }).toBe(2000)
})

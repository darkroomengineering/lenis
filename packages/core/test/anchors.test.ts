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

// each id resolves natively, so `onComplete` is what shows that Lenis found it
test.for([
  { name: 'a raw %', id: '100%', href: '#100%' },
  { name: 'a truncated sequence', id: 'a%2', href: '#a%2' },
  {
    name: 'an encoded special character',
    id: 'footnote-†',
    href: '#footnote-%E2%80%A0',
  },
  {
    name: 'a raw % next to a special character',
    id: '50%-café',
    href: '#50%-café',
  },
  { name: 'a sequence that is part of the id', id: 'a%20b', href: '#a%20b' },
])(
  'anchor to an id with $name scrolls without throwing',
  async ({ id, href }) => {
    const link = setup(id, href)
    const errors: string[] = []
    const onError = (event: ErrorEvent) => errors.push(event.message)
    window.addEventListener('error', onError)
    let completed = false
    lenis = new Lenis({
      autoRaf: true,
      anchors: { immediate: true, onComplete: () => (completed = true) },
    })

    try {
      link.click()

      await expect.poll(() => completed, { timeout: 3000 }).toBe(true)
      expect(errors).toEqual([])
      await expect.poll(() => window.scrollY, { timeout: 3000 }).toBe(2000)
    } finally {
      window.removeEventListener('error', onError)
    }
  }
)

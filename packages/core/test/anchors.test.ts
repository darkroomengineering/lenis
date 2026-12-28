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

// for an href the URL parser rejects, `href` returns the attribute as written
test.for(['http://', '//', 'http://[::1', 'https://:99999/'])(
  'a click on a link to %s does not throw',
  async (href) => {
    const link = setup('target', href)
    link.addEventListener('click', (event) => event.preventDefault())
    const errors: string[] = []
    const onError = (event: ErrorEvent) => errors.push(event.message)
    window.addEventListener('error', onError)
    lenis = new Lenis({ anchors: true, stopInertiaOnNavigate: true })

    try {
      link.click()

      expect(errors).toEqual([])
    } finally {
      window.removeEventListener('error', onError)
    }
  }
)

test('an unparseable link around an anchor link leaves the anchor working', async () => {
  const link = setup('target', '#target')
  const outer = document.createElement('a')
  outer.setAttribute('href', 'http://')
  link.before(outer)
  outer.append(link)
  let completed = false
  lenis = new Lenis({
    autoRaf: true,
    anchors: { immediate: true, onComplete: () => (completed = true) },
  })

  link.click()

  await expect.poll(() => completed, { timeout: 3000 }).toBe(true)
})

// Firefox can still jump to the hash of an earlier test, so `onComplete` is
// what shows whether Lenis scrolled
function scrollsOnClick(link: HTMLAnchorElement, init?: MouseEventInit) {
  let completed = false
  lenis = new Lenis({
    anchors: { immediate: true, onComplete: () => (completed = true) },
  })
  // no page, tab or download opens. Added after Lenis has its own listener, so
  // Lenis still sees a click that the browser is going to follow
  window.addEventListener('click', (event) => event.preventDefault(), {
    once: true,
  })
  link.dispatchEvent(
    new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      composed: true,
      ...init,
    })
  )
  return completed
}

test('a link that changes the query does not scroll the current page', () => {
  const link = setup('target', '?page=2#target')

  expect(scrollsOnClick(link)).toBe(false)
})

test('a link that changes the protocol does not scroll the current page', () => {
  const link = setup('target', '#target')
  link.protocol = location.protocol === 'http:' ? 'https:' : 'http:'

  expect(scrollsOnClick(link)).toBe(false)
})

test('a link that changes the query scrolls when a client-side router took the click', () => {
  const link = setup('target', '?page=2#target')
  link.addEventListener('click', (event) => event.preventDefault())

  expect(scrollsOnClick(link)).toBe(true)
})

// relative links inherit the login of a page opened as `https://user:pass@…`,
// and `location.href` leaves it out
test('an anchor link with a login in its url scrolls', () => {
  const link = setup('target', '#target')
  link.username = 'user'
  link.password = 'pass'

  expect(scrollsOnClick(link)).toBe(true)
})

test.for(['metaKey', 'ctrlKey', 'shiftKey', 'altKey'])(
  'a click with %s on an anchor link does not scroll',
  (key) => {
    const link = setup('target', '#target')

    expect(scrollsOnClick(link, { [key]: true })).toBe(false)
  }
)

test.for([
  { name: 'target', value: '_blank', scrolls: false },
  { name: 'download', value: '', scrolls: false },
  { name: 'target', value: '_self', scrolls: true },
  { name: 'target', value: '_SELF', scrolls: true },
  { name: 'target', value: '_top', scrolls: true },
  { name: 'target', value: '_parent', scrolls: true },
])(
  'a click on an anchor link with $name="$value" scrolls: $scrolls',
  ({ name, value, scrolls }) => {
    const link = setup('target', '#target')
    link.setAttribute(name, value)

    expect(scrollsOnClick(link)).toBe(scrolls)
  }
)

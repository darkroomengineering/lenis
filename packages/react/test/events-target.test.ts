import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vite-plus/test'

import { type LenisRef, ReactLenis } from '../index'

test('eventsTarget can be an element rendered by React', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const ref: { current: LenisRef | null } = { current: null }

  async function show(eventsTarget?: HTMLElement) {
    await act(async () => {
      root.render([
        createElement('div', { key: 'a', id: 'a' }),
        createElement('div', { key: 'b', id: 'b' }),
        createElement(
          ReactLenis,
          { key: 'lenis', ref, options: { autoRaf: false, eventsTarget } },
          createElement('p')
        ),
      ])
    })
    return ref.current?.lenis
  }

  try {
    await show()
    const a = container.querySelector<HTMLElement>('#a')!
    const b = container.querySelector<HTMLElement>('#b')!

    const lenis = await show(a)
    expect(lenis?.options.eventsTarget).toBe(a)
    // a rerender keeps the instance, a new target replaces it
    expect(await show(a)).toBe(lenis)
    expect((await show(b))?.options.eventsTarget).toBe(b)
  } finally {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})

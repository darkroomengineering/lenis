import { act, createElement, Fragment } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vite-plus/test'

import { ReactLenis, useLenis } from '../index'

function CurrentRoot() {
  const lenis = useLenis()
  return createElement('output', null, lenis?.rootElement.id ?? 'none')
}

function provider(id: string) {
  return createElement(
    ReactLenis,
    { key: id, id, root: 'asChild', options: { autoRaf: false } },
    createElement('div')
  )
}

test('unmounting an older root preserves the newer root for external consumers', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)

  async function show(...ids: string[]) {
    await act(async () => {
      root.render(
        createElement(
          Fragment,
          null,
          createElement(CurrentRoot, { key: 'observer' }),
          ...ids.map(provider)
        )
      )
    })
    return container.querySelector('output')?.textContent
  }

  try {
    expect(await show('outgoing')).toBe('outgoing')
    expect(await show('outgoing', 'incoming')).toBe('incoming')
    expect(await show('incoming')).toBe('incoming')
    expect(await show()).toBe('none')
  } finally {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})

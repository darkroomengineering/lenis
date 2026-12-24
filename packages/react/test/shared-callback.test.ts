import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vite-plus/test'

import { type LenisRef, ReactLenis, useLenis } from '../index'

test('unmounting a subscriber keeps a shared callback at its remaining priority', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const ref = createRef<LenisRef>()
  const calls: string[] = []
  const shared = () => calls.push('shared')
  const other = () => calls.push('other')

  function First() {
    useLenis(shared, [], -1)
    useLenis(other)
    return null
  }

  function Last() {
    useLenis(shared, [], 1)
    return null
  }

  async function show(both: boolean) {
    await act(async () => {
      root.render(
        createElement(
          ReactLenis,
          { ref, options: { autoRaf: false } },
          createElement(First),
          both && createElement(Last)
        )
      )
    })

    // Ignore the initial calls on subscription and emit one scroll.
    calls.length = 0
    ref.current?.lenis?.resize()
  }

  try {
    await show(true)
    expect(calls).toEqual(['shared', 'other', 'shared'])
    await show(false)
    expect(calls).toEqual(['shared', 'other'])
  } finally {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})

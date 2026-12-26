import type Lenis from 'lenis'
import { act, createElement, useContext, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, expectTypeOf, test, vi } from 'vite-plus/test'

import {
  LenisContext,
  type LenisContextValue,
  ReactLenis,
  useLenis,
} from '../index'

test('a nested provider shadows the root before its instance is ready', async () => {
  expectTypeOf<LenisContextValue['lenis']>().toEqualTypeOf<Lenis | undefined>()

  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const snapshots: {
    context: LenisContextValue | null
    instance: Lenis | undefined
  }[] = []

  function Probe() {
    const context = useContext(LenisContext)
    const instance = useLenis()
    useLayoutEffect(() => {
      snapshots.push({ context, instance })
    })
    return null
  }

  async function show(nested: boolean) {
    const options = { autoRaf: false }
    await act(async () => {
      root.render(
        createElement(
          ReactLenis,
          { root: 'asChild', id: 'outer', options },
          nested
            ? createElement(
                ReactLenis,
                { id: 'inner', options },
                createElement(Probe)
              )
            : createElement(Probe)
        )
      )
    })
  }

  try {
    await show(false)
    expect(snapshots.at(-1)?.instance?.rootElement.id).toBe('outer')
    snapshots.length = 0
    await show(true)
    expect(snapshots[0]?.context).toMatchObject({ lenis: undefined })
    expect(snapshots[0]?.instance).toBeUndefined()
    const mounted = snapshots.at(-1)
    expect(mounted?.instance?.rootElement.id).toBe('inner')
    expect(mounted?.context?.lenis).toBe(mounted?.instance)
  } finally {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})

import { act, createElement, Fragment, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vite-plus/test'

import { ReactLenis, useLenis } from '../index'

test('useLenis finds the root when it mounts in the commit that registers it', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const onScroll = vi.fn()

  function Consumer() {
    const lenis = useLenis(onScroll)
    return createElement('output', null, lenis ? 'ready' : 'none')
  }

  // rendered on the client only, a common pattern with SSR
  function App() {
    const [mounted, setMounted] = useState(false)
    useEffect(() => setMounted(true), [])
    return createElement(
      Fragment,
      null,
      createElement(ReactLenis, { root: true, options: { autoRaf: false } }),
      mounted && createElement(Consumer)
    )
  }

  try {
    await act(async () => root.render(createElement(App)))
    expect(container.querySelector('output')?.textContent).toBe('ready')
    expect(onScroll).toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})

import type Lenis from 'lenis'
import type { ScrollCallback } from 'lenis'
import { useContext, useEffect, useRef } from 'react'

import { LenisContext, rootLenisContextStore } from './provider'
import { useStore } from './store'
import type { LenisContextValue } from './types'

// Fall back to an empty object if both context and store are not available
const fallbackContext: Partial<LenisContextValue> = {}

interface Subscription {
  lenis: Lenis
  callback: ScrollCallback
  addCallback: LenisContextValue['addCallback']
  removeCallback: LenisContextValue['removeCallback']
  priority: number
  deps: unknown[]
}

function depsEqual(prev: unknown[], next: unknown[]): boolean {
  if (prev.length !== next.length) return false
  for (let i = 0; i < prev.length; i++) {
    if (!Object.is(prev[i], next[i])) return false
  }
  return true
}

/**
 * Hook to access the Lenis instance and its methods
 *
 * @example <caption>Scroll callback</caption>
 *          useLenis((lenis) => {
 *            if (lenis.isScrolling) {
 *              console.log('Scrolling...')
 *            }
 *
 *            if (lenis.progress === 1) {
 *              console.log('At the end!')
 *            }
 *          })
 *
 * @example <caption>Scroll callback with dependencies</caption>
 *          useLenis((lenis) => {
 *            if (lenis.isScrolling) {
 *              console.log('Scrolling...', someDependency)
 *            }
 *          }, [someDependency])
 * @example <caption>Scroll callback with priority</caption>
 *          useLenis((lenis) => {
 *            if (lenis.isScrolling) {
 *              console.log('Scrolling...')
 *            }
 *          }, [], 1)
 * @example <caption>Instance access</caption>
 *          const lenis = useLenis()
 *
 *          handleClick() {
 *            lenis.scrollTo(100, {
 *              lerp: 0.1,
 *              duration: 1,
 *              easing: (t) => t,
 *              onComplete: () => {
 *                console.log('Complete!')
 *              }
 *            })
 *          }
 */
export function useLenis(
  callback?: ScrollCallback,
  deps: unknown[] = [],
  priority = 0
): Lenis | undefined {
  // Try to get the lenis instance from the context first
  const localContext = useContext(LenisContext)
  // Fall back to the root store if the context is not available
  const rootContext = useStore(rootLenisContextStore)
  // Fall back to the fallback context if all else fails
  const currentContext = localContext ?? rootContext ?? fallbackContext

  const { lenis, addCallback, removeCallback } = currentContext

  const subscriptionRef = useRef<Subscription | null>(null)

  useEffect(() => {
    const active = subscriptionRef.current
    const canSubscribe = Boolean(
      callback && addCallback && removeCallback && lenis
    )

    if (
      active &&
      canSubscribe &&
      active.lenis === lenis &&
      active.addCallback === addCallback &&
      active.removeCallback === removeCallback &&
      active.priority === priority &&
      Object.is(active.callback, callback) &&
      depsEqual(active.deps, deps)
    ) {
      return
    }

    if (active) {
      active.removeCallback(active.callback)
      subscriptionRef.current = null
    }

    if (callback && addCallback && removeCallback && lenis) {
      addCallback(callback, priority)
      callback(lenis)
      subscriptionRef.current = {
        lenis,
        callback,
        addCallback,
        removeCallback,
        priority,
        deps: [...deps],
      }
    }
  })

  useEffect(() => {
    return () => {
      const active = subscriptionRef.current
      if (active) {
        active.removeCallback(active.callback)
        subscriptionRef.current = null
      }
    }
  }, [])

  return lenis
}

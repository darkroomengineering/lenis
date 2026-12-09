import type Lenis from 'lenis'
import type { ScrollCallback } from 'lenis'
import { useContext, useEffect, useRef } from 'react'

import { LenisContext, rootLenisContextStore } from './provider'
import { useStore } from './store'
import type { LenisContextValue } from './types'

// Fall back to an empty object if both context and store are not available
const fallbackContext: Partial<LenisContextValue> = {}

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

  const activeRef = useRef<{
    lenis?: Lenis
    addCallback?: LenisContextValue['addCallback']
    removeCallback?: LenisContextValue['removeCallback']
    priority: number
    callback?: ScrollCallback
    deps: unknown[]
  } | null>(null)

  useEffect(() => {
    const prev = activeRef.current
    const unchanged =
      prev !== null &&
      prev.lenis === lenis &&
      prev.addCallback === addCallback &&
      prev.removeCallback === removeCallback &&
      prev.priority === priority &&
      prev.callback === callback &&
      prev.deps.length === deps.length &&
      deps.every((dep, i) => Object.is(dep, prev.deps[i]))

    if (unchanged) return

    if (prev?.removeCallback && prev.callback) {
      prev.removeCallback(prev.callback)
    }

    if (callback && addCallback && removeCallback && lenis) {
      addCallback(callback, priority)
      callback(lenis)
      activeRef.current = {
        lenis,
        addCallback,
        removeCallback,
        priority,
        callback,
        deps,
      }
    } else {
      activeRef.current = null
    }
  })

  useEffect(() => {
    return () => {
      const prev = activeRef.current
      if (prev?.removeCallback && prev.callback) {
        prev.removeCallback(prev.callback)
      }
      activeRef.current = null
    }
  }, [])

  return lenis
}

import Lenis from 'lenis'
import {
  createContext,
  type ForwardRefExoticComponent,
  forwardRef,
  type RefAttributes,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { getRegistryStore, ROOT_KEY } from './store'
import type {
  LenisContextValue,
  LenisInstance,
  LenisProps,
  LenisRef,
  LenisScrollCallback,
} from './types'

export const LenisContext = createContext<LenisContextValue | null>(null)

/**
 * What a provider does with its instance, Lenis or LenisSync: runs the
 * `useLenis` callbacks on its scroll and publishes it to the registry.
 */
export function useProvideLenis(
  lenis: LenisInstance | undefined,
  rootContext: boolean,
  name: string | undefined
) {
  // Handle callbacks
  const callbacksRefs = useRef<
    {
      callback: LenisScrollCallback
      priority: number
    }[]
  >([])

  const addCallback: LenisContextValue['addCallback'] = useCallback(
    (callback, priority) => {
      callbacksRefs.current.push({ callback, priority })
      callbacksRefs.current.sort((a, b) => a.priority - b.priority)
    },
    []
  )

  const removeCallback: LenisContextValue['removeCallback'] = useCallback(
    (callback) => {
      callbacksRefs.current = callbacksRefs.current.filter(
        (cb) => cb.callback !== callback
      )
    },
    []
  )

  // Publish to the named registry so useLenis() / useLenis(name) can reach
  // this instance from outside its subtree. `rootContext` -> the global
  // ROOT_KEY entry, `name` -> its own key; both are entries in one registry.
  useEffect(() => {
    if (!lenis) return

    const keys: string[] = []
    if (rootContext) keys.push(ROOT_KEY)
    if (name && name !== ROOT_KEY) keys.push(name)
    if (keys.length === 0) return

    const value = { lenis, addCallback, removeCallback }
    for (const key of keys) {
      getRegistryStore(key).set(value)
    }

    return () => {
      for (const key of keys) {
        getRegistryStore(key).set(null)
      }
    }
  }, [rootContext, name, lenis, addCallback, removeCallback])

  // Setup callback listeners
  useEffect(() => {
    if (!lenis) return

    const onScroll: LenisScrollCallback = (data) => {
      // A copy, so callbacks added while scrolling wait for the next scroll.
      // One removed while scrolling is not called.
      const entries = [...callbacksRefs.current]
      for (const entry of entries) {
        if (callbacksRefs.current.includes(entry)) entry.callback(data)
      }
    }

    lenis.on('scroll', onScroll)

    return () => {
      lenis.off('scroll', onScroll)
    }
  }, [lenis])

  return { addCallback, removeCallback }
}

/**
 * React component to setup a Lenis instance
 */
export const ReactLenis: ForwardRefExoticComponent<
  LenisProps & RefAttributes<LenisRef>
> = forwardRef<LenisRef, LenisProps>(
  (
    {
      children,
      root = false,
      rootContext = root,
      name,
      options = {},
      className = '',
      ...props
    }: LenisProps,
    ref
  ) => {
    const wrapperRef = useRef<HTMLDivElement>(null)
    const contentRef = useRef<HTMLDivElement>(null)

    const [lenis, setLenis] = useState<Lenis | undefined>(undefined)

    // Setup ref
    useImperativeHandle(
      ref,
      () => ({
        wrapper: wrapperRef.current,
        content: contentRef.current,
        lenis,
      }),
      [lenis]
    )

    // Setup lenis instance
    useEffect(() => {
      const lenis = new Lenis({
        ...options,
        ...(wrapperRef.current &&
          contentRef.current && {
            wrapper: wrapperRef.current!,
            content: contentRef.current!,
          }),
        autoRaf: options?.autoRaf,
      })

      setLenis(lenis)

      return () => {
        lenis.destroy()
        setLenis(undefined)
      }
    }, [
      // compared by reference, an element rendered by React can't be stringified
      options?.eventsTarget,
      JSON.stringify({
        ...options,
        wrapper: null,
        content: null,
        eventsTarget: null,
      }),
    ])

    const { addCallback, removeCallback } = useProvideLenis(
      lenis,
      rootContext,
      name
    )

    if (!children) return null

    return (
      <LenisContext.Provider value={{ lenis, addCallback, removeCallback }}>
        {root ? (
          children
        ) : (
          <div
            ref={wrapperRef}
            className={`${className} ${lenis?.className ?? ''}`.trim()}
            {...props}
          >
            <div ref={contentRef}>{children}</div>
          </div>
        )}
      </LenisContext.Provider>
    )
  }
)

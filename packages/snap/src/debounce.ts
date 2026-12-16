export interface DebouncedFunction<Args extends unknown[]> {
  (...args: Args): void
  cancel: () => void
}

export function debounce<Args extends unknown[]>(
  callback: (...args: Args) => void,
  delay: number
): DebouncedFunction<Args> {
  let timer: ReturnType<typeof setTimeout> | undefined

  const debounced = function <T>(this: T, ...args: Args) {
    clearTimeout(timer)
    timer = setTimeout(() => {
      timer = undefined
      callback.apply(this, args)
    }, delay)
  } as DebouncedFunction<Args>

  /** Drop the call that is waiting, if any */
  debounced.cancel = () => {
    clearTimeout(timer)
    timer = undefined
  }

  return debounced
}

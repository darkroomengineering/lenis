export function debounce<CB extends (...args: unknown[]) => void>(
  callback: CB,
  delay: number
) {
  let timer: ReturnType<typeof setTimeout> | undefined

  function debounced<T>(this: T, ...args: Parameters<typeof callback>): void {
    clearTimeout(timer)
    timer = setTimeout(() => {
      timer = undefined
      callback.apply(this, args)
    }, delay)
  }

  /** Drop the call that is waiting, if any */
  debounced.cancel = () => {
    clearTimeout(timer)
    timer = undefined
  }

  return debounced
}

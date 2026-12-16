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
    timer = setTimeout(() => callback.apply(this, args), delay)
  } as DebouncedFunction<Args>

  debounced.cancel = () => clearTimeout(timer)

  return debounced
}

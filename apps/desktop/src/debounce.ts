export type Debounced<Args extends unknown[]> = ((...args: Args) => void) & { cancel: () => void }

/** Trailing debounce. Later calls replace the pending one. */
export const debounce = <Args extends unknown[]>(
  fn: (...args: Args) => void,
  waitMs: number,
): Debounced<Args> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const wrapped = ((...args: Args) => {
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = undefined
      fn(...args)
    }, waitMs)
  }) as Debounced<Args>
  wrapped.cancel = () => {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
  }
  return wrapped
}

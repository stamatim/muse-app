/**
 * Next enabled index from `from` in `delta` direction. Stops at the ends (menus do
 * not wrap). Start from -1 / length to find the first / last enabled item.
 * Returns -1 when nothing is enabled.
 */
export const stepEnabled = (enabled: readonly boolean[], from: number, delta: 1 | -1): number => {
  for (let index = from + delta; index >= 0 && index < enabled.length; index += delta) {
    if (enabled[index]) return index
  }
  if (from >= 0 && from < enabled.length && enabled[from]) return from
  return enabled.indexOf(true)
}

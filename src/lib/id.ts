/** Short, collision-resistant-enough id for local documents. */
export function uid(prefix = ''): string {
  return (
    prefix +
    Math.random().toString(36).slice(2, 9) +
    Date.now().toString(36).slice(-4)
  )
}

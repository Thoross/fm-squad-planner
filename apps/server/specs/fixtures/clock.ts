// A clock a test moves by hand, for code that takes `now: () => Date`.
export function movableClock(start: string) {
  let current = new Date(start)
  return {
    now: () => current,
    set: (iso: string) => {
      current = new Date(iso)
    },
  }
}

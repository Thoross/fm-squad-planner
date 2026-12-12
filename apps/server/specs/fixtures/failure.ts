// The error a promise rejects with, or undefined if it resolves. Lets a spec
// assert on a refused query's SQLSTATE without try/catch.
export const failure = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => undefined,
    (error: unknown) => error,
  )

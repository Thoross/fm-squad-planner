/** Let pending promise callbacks run. */
export const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0))

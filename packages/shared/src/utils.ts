type Stage<Input, Output> = (value: Input) => Output

type Stages<Input, Outputs extends unknown[]> = {
  [Index in keyof Outputs]: Stage<
    [Input, ...Outputs][Index & keyof [Input, ...Outputs]],
    Outputs[Index]
  >
}

type LastOutput<Outputs extends unknown[], FirstOutput> = Outputs extends [
  ...unknown[],
  infer Output,
]
  ? Output
  : FirstOutput

/** Compose unary functions from left to right. */
export function pipe(): <Value>(value: Value) => Value
export function pipe<Input, A>(first: Stage<Input, A>): Stage<Input, A>
export function pipe<Input, A, B>(first: Stage<Input, A>, second: Stage<A, B>): Stage<Input, B>
export function pipe<Input, A, B, C>(
  first: Stage<Input, A>,
  second: Stage<A, B>,
  third: Stage<B, C>,
): Stage<Input, C>
export function pipe<Input, A, B, C, D>(
  first: Stage<Input, A>,
  second: Stage<A, B>,
  third: Stage<B, C>,
  fourth: Stage<C, D>,
): Stage<Input, D>
export function pipe<Value>(...stages: Stage<Value, Value>[]): Stage<Value, Value>
export function pipe<Input, FirstOutput, Outputs extends unknown[]>(
  first: Stage<Input, FirstOutput>,
  ...stages: Stages<FirstOutput, Outputs>
): Stage<Input, LastOutput<Outputs, FirstOutput>>
export function pipe(...stages: Stage<never, unknown>[]): Stage<unknown, unknown> {
  return (input) =>
    // The overloads verify that each stage accepts the preceding stage's output.
    stages.reduce((value, stage) => stage(value as never), input)
}

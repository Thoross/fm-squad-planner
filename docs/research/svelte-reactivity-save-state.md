# How Svelte 5 reactivity should hold a loaded save — findings

Research output for ticket `04-svelte-reactivity-save-state` ("How Svelte 5 reactivity
should hold a loaded save"), branch `research/svelte-reactivity-save-state`.

**Facts and citations only.** The decisions belong to
`05-storage-interface-contract` and `11-routing-and-app-shell`. Where the primary
sources are silent or ambiguous, this file says so explicitly rather than guessing.

## Method and provenance

- **Sources: primary only.** Everything below is from Svelte's and SvelteKit's own
  official documentation at `svelte.dev/docs`.
- Retrieved **2026-11-07** via the official machine-readable mirrors of those same
  docs pages, which the Svelte team publishes and generates "from the same source as
  the official documentation"
  ([svelte.dev/llms.txt](https://svelte.dev/llms.txt)):
  - [`https://svelte.dev/docs/svelte/llms.txt`](https://svelte.dev/docs/svelte/llms.txt)
  - [`https://svelte.dev/docs/kit/llms.txt`](https://svelte.dev/docs/kit/llms.txt)
  Each claim below also cites the human-facing page URL it corresponds to.
- **No secondary sources were used.** No blog posts, no Stack Overflow, no
  third-party write-ups.

> [!IMPORTANT] **Version context discovered while researching — read this first.**
> The current SvelteKit docs are **SvelteKit 3** docs, and SvelteKit 3 changed things
> this project has not yet committed to, because the repo is not scaffolded yet:
> - `svelte.config.js` **is no longer supported**. Project config (including
>   `adapter`) is passed to the `sveltekit` Vite plugin in `vite.config.js`; options
>   formerly under `config.kit.*` are now top-level plugin options.
> - `$lib` **is now `#lib`**.
> - `$app/stores` **was removed in 3.0**; `$app/state` replaces it.
> - `$app/environment` is **deprecated** in favour of `$app/env` (removal in
>   SvelteKit 4). Likewise `$env/static/*` and `$env/dynamic/*` are deprecated in
>   favour of "explicit environment variables".
> - `invalidateAll` is deprecated in favour of `refreshAll`.
> - Minimum versions: Node 22.17, TypeScript 6, Svelte 5.57.1, Vite 8.0.12,
>   `@sveltejs/vite-plugin-svelte` 7.
>
> Source: [Migrating to SvelteKit v3](https://svelte.dev/docs/kit/migrating-to-sveltekit-3),
> [`$app/environment`](https://svelte.dev/docs/kit/$app-environment),
> [`$app/stores`](https://svelte.dev/docs/kit/$app-stores).
>
> This matters for the two deciding tickets: any plan written against pre-3
> SvelteKit shapes (`svelte.config.js`, `$lib`, `$app/stores`) is already stale.

---

## Q1. The current idiomatic way to hold a large, deeply-nested, long-lived client state tree — runes vs stores

### What the docs recommend

The Stores page has an explicit "When to use stores" section:

> "Prior to Svelte 5, stores were the go-to solution for creating cross-component
> reactive states or extracting logic. **With runes, these use cases have greatly
> diminished.**"
>
> - "when extracting logic, it's better to take advantage of runes' universal
>   reactivity: You can use runes outside the top level of components and even place
>   them into JavaScript or TypeScript files (using a `.svelte.js` or `.svelte.ts`
>   file ending)"
> - "when creating shared state, you can create a `$state` object containing the
>   values you need and then manipulate said state"
>
> — [Stores § When to use stores](https://svelte.dev/docs/svelte/stores#When-to-use-stores)

The same section gives the residual case **for** stores:

> "Stores are still a good solution when you have **complex asynchronous data
> streams** or it's important to have **more manual control over updating values or
> listening to changes**. If you're familiar with RxJs and want to reuse that
> knowledge, the `$` also comes in handy for you."
>
> — [Stores § When to use stores](https://svelte.dev/docs/svelte/stores#When-to-use-stores)

The Best practices page is blunter, under "Avoid legacy features":

> "- use classes with `$state` fields to share reactivity between components,
> **instead of using stores**"
>
> — [Best practices § Avoid legacy features](https://svelte.dev/docs/svelte/best-practices#Avoid-legacy-features)

And SvelteKit's own State management page carries a `LEGACY` callout:

> "You also use stores from `svelte/store` for this, but **when using Svelte 5 it is
> recommended to make use of universal reactivity instead**."
>
> — [SvelteKit § State management § Using state and stores with context](https://svelte.dev/docs/kit/state-management#Using-state-and-stores-with-context)

### Migration position

- Stores are **not deprecated and not removed**. `svelte/store` is still a documented
  module with `writable`, `readable`, `derived`, `readonly`, `get`, plus the
  interop helpers `toStore(get, set?)` and `fromStore(store)` which bridge between
  runes and the store contract.
  — [`svelte/store`](https://svelte.dev/docs/svelte/svelte-store)
- The `$store` auto-subscription *syntax* is constrained and discouraged. Compiler
  warning text: "Using a `$` prefix to refer to the value of a store is only possible
  inside `.svelte` files… **Consider migrating to runes instead.**"
  — [Compiler warnings](https://svelte.dev/docs/svelte/compiler-warnings)
- The Svelte 5 migration guide's framing of why runes exist speaks directly to this
  project's shape: pre-5 reactivity "was constrained — a `let` declaration anywhere
  else was not reactive. **This forced you to resort to using stores when refactoring
  code out of the top level of components for reuse.** This meant you had to learn an
  entirely separate reactivity model, and the result often wasn't as nice to work
  with."
  — [Svelte 5 migration guide](https://svelte.dev/docs/svelte/v5-migration-guide)

### Caveat the docs raise specifically about *large* state

The Best practices page attaches an explicit performance trade-off to deep
reactivity, and names the escape hatch:

> "Objects and arrays (`$state({...})` or `$state([...])`) are made deeply reactive,
> meaning mutation will trigger updates. **This has a trade-off: in exchange for
> fine-grained reactivity, the objects must be proxied, which has performance
> overhead.** In cases where you're dealing with **large objects that are only ever
> reassigned (rather than mutated), use `$state.raw` instead.** This is often the
> case with API responses, for example."
>
> — [Best practices § `$state`](https://svelte.dev/docs/svelte/best-practices#$state)

Also: "Only use the `$state` rune for variables that should be *reactive*… Everything
else can be a normal variable." (same page)

`$state.raw` is documented as: "State declared with `$state.raw` **cannot be
mutated; it can only be reassigned**… This can improve performance with large arrays
and objects that you weren't planning to mutate anyway, since it avoids the cost of
making them reactive. **Note that raw state can contain reactive state** (for
example, a raw array of reactive objects)."
— [`$state.raw`](https://svelte.dev/docs/svelte/$state#$state.raw)

### Ambiguity / not documented

- **The docs never quantify "large".** There is no documented threshold, benchmark,
  node count, or guidance on where proxy overhead becomes material. A save graph of
  save → clubs → seasons → players/formations/depth-slots/transfer-plans is not
  addressable from the docs; this is a measurement question, not a documentation one.
- The docs give no documented recipe for a **mixed** tree (e.g. raw outer container
  holding reactive leaves) beyond the one sentence that it is possible.
- `$state` vs class-with-`$state`-fields: the docs recommend classes for sharing
  reactivity (Best practices) and say "if you find yourself writing code like that
  [getter plumbing], consider using classes instead"
  ([`$state` § Passing state into functions](https://svelte.dev/docs/svelte/$state#Passing-state-into-functions)),
  but they never compare the two for a deep domain graph specifically.

---

## Q2. Deep reactivity semantics, proxying, and crossing into plain non-Svelte modules

This is the question with the most documented gotchas, and they bear directly on
"the storage interface will be a plain TypeScript module, and the depth-risk module
should be pure".

### What `$state` does to nested objects and arrays

> "If `$state` is used with an array or a simple object, the result is a **deeply
> reactive state proxy**. Proxies allow Svelte to run code when you read or write
> properties, including via methods like `array.push(...)`, triggering granular
> updates."
>
> "State is **proxified recursively until Svelte finds something other than an array
> or simple object** (like a class or an object created with `Object.create`)."
>
> "If you push a new object to the array, **it will also be proxified**."
>
> — [`$state` § Deep state](https://svelte.dev/docs/svelte/$state#Deep-state)

So: plain objects and arrays are proxied all the way down; **class instances and
`Object.create(...)` objects are the boundary** where proxying stops.

> "**Class instances are not proxied.** Instead, you can use `$state` in class fields
> (whether public or private), or as the first assignment to a property immediately
> inside the `constructor`."
>
> — [`$state` § Classes](https://svelte.dev/docs/svelte/$state#Classes)

Reactive built-ins (`Map`, `Set`, `Date`, `URL`, `URLSearchParams`) are **not**
automatic — you must opt in by importing `SvelteMap`, `SvelteSet`, `SvelteDate`,
`SvelteURL`, `SvelteURLSearchParams` from
[`svelte/reactivity`](https://svelte.dev/docs/svelte/svelte-reactivity).
Relevant if the save graph wants `Map`-keyed lookups (e.g. players by id).

### Documented gotchas when state crosses a module/function boundary

1. **The proxy is not the original object; the original is never mutated.**
   > "When you update properties of proxies, the original object is *not* mutated. If
   > you need to use your own proxy handlers in a state proxy, you should wrap the
   > object *after* wrapping it in `$state`."
   — [`$state` § Deep state](https://svelte.dev/docs/svelte/$state#Deep-state)

   And identity differs:
   > "`$state(...)` creates a proxy of the value it is passed. The proxy and the value
   > have different identities, meaning equality checks will always return `false`:
   > `value === proxy; // always false`" … "To resolve this, ensure you're comparing
   > values where both values were created with `$state(...)`, or neither were. Note
   > that `$state.raw(...)` will *not* create a state proxy."
   — [Runtime warnings § `state_proxy_equality_mismatch`](https://svelte.dev/docs/svelte/runtime-warnings#Client-warnings-state_proxy_equality_mismatch)

   **Direct consequence for this project:** if a pure module is handed reactive
   state and returns a reference to something it was given, identity comparisons
   between "the thing the store wrote" and "the thing in the tree" are unreliable
   unless both sides came from the same proxy.

2. **Pass-by-value: a plain function receives a snapshot of the current value, not a
   live link.**
   > "JavaScript is a *pass-by-value* language — when you call a function, the
   > arguments are the *values* rather than the *variables*." … "State in Svelte is no
   > different — when you reference something declared with the `$state` rune …
   > you're accessing its *current value*."
   — [`$state` § Passing state into functions](https://svelte.dev/docs/svelte/$state#Passing-state-into-functions)

   Documented workarounds: pass getter functions (`add(() => a, () => b)`), or pass an
   object and read its properties at call time ("'functions' is broad — it encompasses
   properties of proxies and `get`/`set` properties"), or use classes.

   Note the asymmetry: passing **the proxy object itself** into a plain module *does*
   give that module live read/write access to the tree (reads and writes go through
   the proxy traps). Passing a **primitive** or a **destructured** value does not.

3. **Destructuring severs reactivity.**
   > "Note that if you destructure a reactive value, the references are not reactive —
   > as in normal JavaScript, they are evaluated at the point of destructuring."
   — [`$state` § Deep state](https://svelte.dev/docs/svelte/$state#Deep-state)

   (Contrast: destructuring a **`$derived`** *does* keep each variable reactive —
   [`$derived` § Destructuring](https://svelte.dev/docs/svelte/$derived#Destructuring).)

4. **You cannot export a reassigned `$state` across modules.** This is the single
   most load-bearing cross-module rule.
   > "You can declare state in `.svelte.js` and `.svelte.ts` files, but you can only
   > *export* that state if it's **not directly reassigned**."

   The explanation: the compiler rewrites every reference to `$.get`/`$.set`, "and
   since the compiler only operates on one file at a time, if another file imports
   `count` Svelte doesn't know that it needs to wrap each reference in `$.get` and
   `$.set`" — so `typeof count` is `'object'`, not `'number'`, in the importer.

   Two documented options: export an object and mutate its properties
   (`export const counter = $state({ count: 0 })`), **or** keep the variable private
   and export accessor functions (`getCount()` / `increment()`).
   — [`$state` § Passing state across modules](https://svelte.dev/docs/svelte/$state#Passing-state-across-modules)

   Also: runes are only available in `.svelte`, `.svelte.js` and `.svelte.ts` files.
   > "Besides `.svelte` files, Svelte also operates on `.svelte.js` and `.svelte.ts`
   > files. These behave like any other `.js` or `.ts` module, **except that you can
   > use runes**."
   — [`.svelte.js` and `.svelte.ts` files](https://svelte.dev/docs/svelte/svelte-js-files)

   **Consequence:** a plain `.ts` storage module cannot declare or hold runes at all.
   It can only receive values (proxies or snapshots) as arguments and return plain
   values. That is a hard, documented constraint, and it is compatible with "the
   storage interface will be a plain TypeScript module" — but it means the reactive
   wrapper must live in a `.svelte.ts` file on the app side of the seam.

5. **`??=` / logical-assignment on a state property discards the pushed value.**
   > "the array being pushed to when the button is first clicked is the `[]` on the
   > right-hand side of the assignment, but the resulting value of `object.array` is an
   > empty state proxy. **As a result, the pushed value will be discarded.**"
   Fix: split into two statements.
   — [Runtime warnings § `assignment_value_stale`](https://svelte.dev/docs/svelte/runtime-warnings)

   This is exactly the shape of code a "hydrate the save from storage" routine
   tends to write (`save.clubs ??= []; …`), so it is worth flagging to the storage
   ticket.

6. **Mutating state that doesn't belong to the component warns.**
   `ownership_invalid_mutation`: "Mutating unbound props (`%name%`…) is strongly
   discouraged. Consider using `bind:%prop%={...}`… (or using a callback) instead."
   — [Runtime warnings § `ownership_invalid_mutation`](https://svelte.dev/docs/svelte/runtime-warnings#Client-warnings-ownership_invalid_mutation)

7. **`$derived` results are *not* made deeply reactive.**
   > "Unlike `$state`, which converts objects and arrays to deeply reactive proxies,
   > `$derived` values are left as-is." … but if the *source* was deeply reactive,
   > "you can change (or `bind:` to) properties of `selected` and it will affect the
   > underlying `items` array."
   — [`$derived` § Deriveds and reactivity](https://svelte.dev/docs/svelte/$derived#Deriveds-and-reactivity)

   Relevant to the pure depth-risk module: `$derived.by(() => computeDepthRisk(save))`
   returns whatever the pure function returns, un-proxied. Good — the pure module's
   output stays a plain value. But note the pure function **reads through proxies**,
   so every property it touches synchronously becomes a dependency:
   > "Anything read synchronously inside the `$derived` expression (or `$derived.by`
   > function body) is considered a *dependency* of the derived state."
   — [`$derived` § Understanding dependencies](https://svelte.dev/docs/svelte/$derived#Understanding-dependencies)
   `untrack` is the documented exemption.

   Also documented: push-pull. "when state is updated, everything that depends on
   the state … is immediately notified of the change (the 'push'), but **derived
   values are not re-evaluated until they are actually read** (the 'pull')". And "if
   the new value of a derived is referentially identical to its previous value,
   downstream updates will be skipped."
   — [`$derived` § Update propagation](https://svelte.dev/docs/svelte/$derived#Update-propagation)

8. **Devtools logging of proxies is misleading.** `console_log_state` warning:
   "When logging a proxy, browser devtools will log the proxy itself rather than the
   value it represents. In the case of Svelte, the 'target' of a `$state` proxy might
   not resemble its current value, which can be confusing." Use `$inspect` or
   `$state.snapshot`.
   — [Runtime warnings § `console_log_state`](https://svelte.dev/docs/svelte/runtime-warnings)

9. Svelte 5 **requires** `Proxy`, i.e. a modern browser; the IE-friendly `legacy`
   compiler option no longer exists.
   — [Svelte 5 migration guide § Modern browser required](https://svelte.dev/docs/svelte/v5-migration-guide)

### Ambiguity / not documented

- **The docs never state what happens when a proxy is passed to `structuredClone`,
  `JSON.stringify`, `IndexedDB.put`, or `postMessage`.** They only say `$state.snapshot`
  "is handy when you want to pass some state to an external library or API that
  doesn't expect a proxy, such as `structuredClone`" — an implication, not a
  statement, and no error behaviour is specified. See Q5.
- No documented guidance on **proxy depth/perf for a graph of this shape**, nor on
  whether re-proxying on every load is a measurable cost.
- No documented statement on whether a proxy handed to a pure function and **stored**
  by that function (closure capture) is safe; the ownership warning covers components,
  not plain modules.

---

## Q3. Where state may live so it survives client-side navigation without leaking across users/sessions

### Module-level state survives navigation (it is never torn down)

Module-level `$state` in a `.svelte.js`/`.svelte.ts` file is the documented mechanism
for app-wide shared state:
`export const userState = $state({ name: 'name' })`, imported wherever needed.
— [Stores § When to use stores](https://svelte.dev/docs/svelte/stores#When-to-use-stores)

### The documented SSR leak warning (verbatim, Svelte side)

Svelte's Context page has a section titled **"Replacing global state"**:

> "When you have state shared by many different components, you might be tempted to
> put it in its own module and just import it wherever it's needed… **In many cases
> this is perfectly fine, but there is a risk:** if you mutate the state during
> server-side rendering (which is discouraged, but entirely possible!) … **then the
> data may be accessible by the *next* user. Context solves this problem because it
> is not shared between requests.**"
>
> — [Context § Replacing global state](https://svelte.dev/docs/svelte/context#Replacing-global-state)

Best practices repeats it as a rule:

> "**Consider using context instead of declaring state in a shared module.** This
> will scope the state to the part of the app that needs it, and eliminate the
> possibility of it leaking between users when server-side rendering. Use
> `createContext` rather than `setContext` and `getContext`, as it provides type
> safety."
>
> — [Best practices § Context](https://svelte.dev/docs/svelte/best-practices#Context)

### The documented SSR leak warning (SvelteKit side)

SvelteKit's State management page is stronger and gives the canonical escape clause:

> "**Avoid shared state on the server.** … servers are often long-lived and shared by
> multiple users. For that reason **it's important not to store data in shared
> variables**… The `user` variable is shared by everyone who connects to this server.
> If Alice submitted an embarrassing secret, and Bob visited the page after her, Bob
> would know Alice's secret."
>
> "**Using state and stores with context** … app state and app stores on the server
> use Svelte's context API — the state (or store) is attached to the component tree
> with `setContext`… We can do the same thing with our own state."
>
> **"If you're not using SSR (and can guarantee that you won't need to use SSR in
> future) then you can safely keep state in a shared module, without using the
> context API."**
>
> — [SvelteKit § State management](https://svelte.dev/docs/kit/state-management)

That last sentence is the one the routing/app-shell ticket needs: for a
`export const ssr = false` app, the docs explicitly bless module-level state.
It is conditional on *guaranteeing* SSR is never adopted later.

### Context mechanics relevant here

- Current API is `createContext<T>()` returning a `[get, set, has]` triplet; added in
  **5.40**. `setContext`/`getContext` remain the alternative for earlier versions, and
  `createContext` "is preferred since it provides better type safety and makes it
  unnecessary to use keys."
- **Reassigning context state breaks the link:** "if you *reassign* `counter` instead
  of updating it, you will 'break the link'" — mutate `counter.count = 0`, don't
  assign a whole new object. "Svelte will warn you if you get it wrong." This is a
  real hazard for "load a different save" (which is naturally a whole-object
  replacement).
- To pass **primitives** through context, "use functions as described in Passing state
  into functions".
- Context does not leak across mount trees: "Each call to `mount`, `hydrate` or
  `render` creates a separate wrapper instance, so the context does not leak into
  other mounted components." (useful for Vitest browser-mode component tests)
- — [Context](https://svelte.dev/docs/svelte/context)

### Components are reused across navigation (a correctness trap, not a leak)

> "When you navigate around your application, SvelteKit **reuses existing layout and
> page components**… navigating from `/blog/my-short-post` to `/blog/my-long-post`
> won't cause the layout, page and any other components within to be destroyed and
> recreated. Instead the `data` prop … will update … and, because the code isn't
> rerunning, lifecycle methods like `onMount` and `onDestroy` won't rerun and
> `estimatedReadingTime` won't be recalculated." Fix: use `$derived`.
>
> "If your code in `onMount` and `onDestroy` has to run again after navigation you can
> use `afterNavigate` / `beforeNavigate`." Force a remount with `{#key page.url.pathname}`.
>
> — [State management § Component and page state is preserved](https://svelte.dev/docs/kit/state-management#Component-and-page-state-is-preserved)

Similarly, after a `load` rerun: "it does *not* cause the component to be recreated.
As a result, **internal state is preserved**. If this isn't what you want, you can
reset whatever you need to reset inside an `afterNavigate` callback, and/or wrap your
component in a `{#key ...}` block."
— [Loading data § When do load functions rerun?](https://svelte.dev/docs/kit/load#Rerunning-load-functions-When-do-load-functions-rerun)

### Other documented places state may live

- **URL search params** — "If you have state that should survive a reload and/or
  affect SSR, such as filters or sorting rules on a table, URL search parameters …
  are a good place to put them." Readable in `load` via `url`, in components via
  `page.url.searchParams`.
  — [State management § Storing state in the URL](https://svelte.dev/docs/kit/state-management#Storing-state-in-the-URL)
- **Snapshots** — per-history-entry ephemeral state; see Q5.
- **Shallow routing / `page.state`** via `goto(url, { shallow: true })` for
  history-associated state without a navigation.
  — [Page state & shallow routing](https://svelte.dev/docs/kit/shallow-routing)
- `$app/state` exposes three **read-only** reactive objects: `page`, `navigating`,
  `updated`. "On the server, values can only be read during rendering (in other words
  *not* in e.g. `load` functions). In the browser, the values can be read at any
  time." "Changes to `page` are available exclusively with runes."
  — [`$app/state`](https://svelte.dev/docs/kit/$app-state)

### Ambiguity / not documented

- The docs frame the leak risk **entirely** as an SSR/multi-request concern. There is
  **nothing documented** about leaking between *saves* or *user profiles within one
  browser tab* — that is an application concern the docs do not address. "Doesn't leak
  across users/sessions" in the ticket's sense (two FM saves, or a logged-out local
  save vs a logged-in remote one) is **not a documented topic**.
- There is no documented guidance on **tearing down / replacing** a large module-level
  state tree when switching saves, beyond the reassignment rules above.

---

## Q4. Interaction with SvelteKit load functions when the data source may be local storage

### The two load kinds, and what applies with no server

> "`+page.js` and `+layout.js` files export *universal* `load` functions that run both
> on the server and in the browser; `+page.server.js` and `+layout.server.js` files
> export *server* `load` functions that only run server-side."
>
> "By default, universal `load` functions run on the server during SSR when the user
> first visits your page. They will then run again during hydration… All subsequent
> invocations of universal `load` functions happen in the browser. … **If you disable
> server-side rendering, you'll get an SPA and universal `load` functions *always* run
> on the client.**"
>
> — [Loading data § Universal vs server](https://svelte.dev/docs/kit/load#Universal-vs-server)

That last sentence is the key enabling fact: with `export const ssr = false`, a
universal `load` is a client-only function and may freely touch `localStorage` /
IndexedDB, because it never runs on a server.

### Return-value constraints differ sharply

> "A **universal** `load` function can return an object containing **any values,
> including things like custom classes and component constructors**."
>
> "A **server** `load` function must return data that can be serialized with
> [devalue] — anything that can be represented as JSON plus things like `BigInt`,
> `Date`, `Map`, `Set` and `RegExp`, or repeated/cyclical references… If you need to
> serialize/deserialize custom types, use transport hooks."
>
> — [Loading data § Output](https://svelte.dev/docs/kit/load#Universal-vs-server-Output)

So a universal `load` can hand a page a live class instance or a reactive object; a
server `load` cannot.

### `load` must be pure — and this is the rule most relevant to the storage ticket

> "**No side-effects in load.** … your `load` functions should be *pure* — no
> side-effects (except maybe the occasional `console.log(...)`). For example, you
> might be tempted to write to a store or global state inside a `load` function so
> that you can use the value in your components: … **NEVER DO THIS!** … As with the
> previous example, this puts one user's information in a place that is shared by
> *all* users. Instead, just return the data … and pass it around to the components
> that need it, or use `page.data`."
>
> "**If you're not using SSR, then there's no risk of accidentally exposing one user's
> data to another. But you should still avoid side-effects in your `load` functions —
> your application will be much easier to reason about without them.**"
>
> — [State management § No side-effects in load](https://svelte.dev/docs/kit/state-management#No-side-effects-in-load)

Note the carve-out *and* the retained recommendation. The docs do not forbid it in an
SPA; they say it is no longer a security problem but still bad design.

### Rerun semantics (what makes `load` re-read the save)

A `load` reruns when: it read a changed `params` property; it read a changed `url`
property ("Properties in `request.url` are *not* tracked"); it called
`url.searchParams.get/getAll/has` for a changed param; it called `await parent()` and
a parent reran; **it declared a dependency on a specific URL via `fetch` (universal
load only) or `depends`, and that URL was marked invalid with `invalidate(url)`**; or
all active loads were rerun with `refreshAll()`.
— [Loading data § When do load functions rerun?](https://svelte.dev/docs/kit/load#Rerunning-load-functions-When-do-load-functions-rerun)

`depends` + `invalidate` is the documented hook for a **non-`fetch`** data source —
it takes arbitrary URL-ish identifiers, which is how a `localStorage`-backed load
would be invalidated. The docs describe `depends` only in terms of the `LoadEvent`
API reference, not with a storage example (see gap below).

`untrack` is documented for exempting a read from dependency tracking.
— [Loading data § Untracking dependencies](https://svelte.dev/docs/kit/load#Rerunning-load-functions-Untracking-dependencies)

### Page options for a serverless app

- `export const ssr = false` → "it renders an empty 'shell' page instead. This is
  useful if your page is unable to be rendered on the server (because you use
  browser-only globals like `document` for example)… If you add `export const
  ssr = false` to your root `+layout.js`, your entire app will only be rendered on the
  client — which essentially means you turn your app into an SPA."
- A caution that bites browser-only code: "If all your page options are boolean or
  string literal values, SvelteKit will evaluate them statically. If not, it will
  import your `+page.js` or `+layout.js` file on the server … so it can evaluate the
  options. In the second case, **browser-only code must not run when the module is
  loaded.** In practice, this means you should import browser-only code in your
  `+page.svelte` or `+layout.svelte` file instead."
- — [Page options](https://svelte.dev/docs/kit/page-options)

### A naming landmine for the "remote" storage implementation

Server-only module detection is **filename- and directory-based**, and in SvelteKit 3
it applies project-wide:

> "You can make a module server-only in two ways: Add a `server` segment to the
> filename, e.g. `server.js` or `secrets.server.ts`. **This works for any file in the
> project directory.** Place it in a `server` directory anywhere in your project
> except inside `src/routes` or the `static` directory."
>
> (`LEGACY`: "In SvelteKit 2, `server` directories were only recognised in the
> `src/lib` folder.")
>
> Importing one from browser code is a build error: "Cannot import … into code that
> runs in the browser, as this could leak sensitive information." The whole import
> chain is considered unsafe even if only an innocent export is used. Works for
> dynamic and interpolated imports too.
>
> "Unit testing frameworks like Vitest do not distinguish between server-only and
> public-facing code. For this reason, illegal import detection is disabled when
> running tests, as determined by `process.env.TEST === 'true'`."
>
> — [Server-only modules](https://svelte.dev/docs/kit/server-only-modules)

**Direct consequence for the storage ticket:** do **not** name the remote/API
implementation `*.server.ts` or put it in a `server/` directory. It is client code
that talks to a remote origin — the `server` segment would make it un-importable from
the browser. And because detection is disabled under Vitest, the failure would show
up only at build/dev time, not in tests.

### Remote functions are not available to this topology

Remote functions "can be *called* anywhere in your app, but always *run* on the
server". They are experimental (opt-in via `experimental.remoteFunctions` +
`compilerOptions.experimental.async`), remote modules cannot live in a `server`
directory, and "**Queries cannot be used when the entire page is prerendered** …
such as when using `adapter-static`."
— [Remote functions](https://svelte.dev/docs/kit/remote-functions)

### Ambiguity / not documented — significant

- **The SvelteKit docs contain no guidance whatsoever on using `localStorage` or
  IndexedDB as a `load` data source.** A full-text search of the SvelteKit docs for
  `localStorage` / `IndexedDB` returns only unrelated hits (Node's
  `AsyncLocalStorage`). The Svelte docs mention `localStorage` exactly once, in the
  stores reference: "Note that the value of a `writable` is lost when it is destroyed,
  for example when the page is refreshed. However, **you can write your own logic to
  sync the value to for example the `localStorage`**."
  — [`svelte/store` § `writable`](https://svelte.dev/docs/svelte/svelte-store#writable)
  That single sentence is the entirety of the official browser-persistence story.
  **There is no documented pattern for persistence at all.** This is a genuine gap,
  not a search failure.
- Consequently: whether a save should be read in a universal `load` vs in a
  `.svelte.ts` module/context at app-shell level is **not answerable from the docs**.
  The docs supply the constraints (load must be pure; universal load is client-only
  when `ssr = false`; universal load may return anything) but express no preference.
- `depends()` is documented as an API but with **no example** of using it for a
  non-HTTP source such as browser storage.
- Nothing documented about the **interaction between `load`-returned `data` and a
  long-lived reactive tree** — i.e. whether to treat `data` as the source of truth or
  to hydrate a module/context tree once from it. Both the component-reuse note and
  the "pass state down, not up" note are relevant, but the docs don't join them up
  for this case.

---

## Q5. Serialisation — getting a plain, structured-cloneable snapshot out of reactive state

### `$state.snapshot`

> "To take a static snapshot of a deeply reactive `$state` proxy, use
> `$state.snapshot`:
> ```js
> let counter = $state({ count: 0 });
> // Will log `{ count: ... }` rather than `Proxy { ... }`
> console.log($state.snapshot(counter));
> ```
> **This is handy when you want to pass some state to an external library or API that
> doesn't expect a proxy, such as `structuredClone`.**
>
> **If a value has a `toJSON` method, the snapshot will clone the value returned from
> `toJSON` instead of the original object.**"
>
> — [`$state.snapshot`](https://svelte.dev/docs/svelte/$state#$state.snapshot)

### The uncloneable-value failure mode (important, and easy to miss)

`$state.snapshot` **does not throw** on uncloneable values. It silently returns the
original:

> `state_snapshot_uncloneable`:
> "Value cannot be cloned with `$state.snapshot` — the original value was returned"
> / "The following properties cannot be cloned with `$state.snapshot` — the return
> value contains the originals: %properties%"
>
> "`$state.snapshot` tries to clone the given value in order to return a reference
> that no longer changes. **Certain objects may not be cloneable, in which case the
> original value is returned.** In the following example, `property` is cloned, but
> `window` is not, because DOM elements are uncloneable."
>
> — [Runtime warnings § `state_snapshot_uncloneable`](https://svelte.dev/docs/svelte/runtime-warnings)

So a snapshot is **partial** if any branch is uncloneable, and the signal is a dev
warning, not an exception. For a snapshot/undo feature over a save graph, keeping the
graph to plain-data types is what makes the snapshot total.

Browser-support baseline: `$state.snapshot` — Chrome 98, Firefox 94, Safari 15.4.
— [Browser support](https://svelte.dev/docs/svelte/browser-support)

### The other serialisers in play

- **devalue** is the serialiser SvelteKit/Svelte use where structured data must cross
  a boundary. Server `load` return values must be devalue-serializable: "anything that
  can be represented as JSON plus things like `BigInt`, `Date`, `Map`, `Set` and
  `RegExp`, or repeated/cyclical references".
  — [Loading data § Output](https://svelte.dev/docs/kit/load#Universal-vs-server-Output)
  Custom types go through the `transport` hook.
- **Snapshots** (SvelteKit's history-entry state) also use devalue:
  > "Captured values are serialized with devalue, which handles JSON, objects such as
  > `Date` and `Map`, and custom types specified in your `transport` hook. **The
  > serialized data is persisted to `sessionStorage`**, which allows the state to be
  > restored when the page is reloaded, or when the user navigates back from a
  > different site."
  >
  > "**Avoid returning very large objects from `capture`** — once captured, objects
  > will be retained in memory for the duration of the session, and in extreme cases
  > may be too large to persist to `sessionStorage`."
  >
  > — [Snapshots](https://svelte.dev/docs/kit/snapshots)

  Current API is the `snapshot({ capture, restore, reset?, id? })` helper from
  `$app/navigation`, callable from any component during initialization. The old
  `export const snapshot = {...}` form from `+page.svelte` is **deprecated**, and
  "Values captured this way are serialized as JSON, and shallow navigations do not
  capture them." IDs are derived from the stack trace unless given explicitly.

  **Note the name collision:** SvelteKit "snapshots" are ephemeral DOM/UI state tied
  to a history entry, and are explicitly warned against for large objects. They are
  *not* the mechanism for this project's save-snapshot/undo feature.
- `hydratable` (Svelte, 5.36+, requires `experimental.async`) also uses devalue and
  "can serialize all sorts of things including `Map`, `Set`, `URL`, and `BigInt`",
  plus promises. It is an SSR→hydration mechanism and so irrelevant to a
  `ssr = false` app, but it is the documented statement of what devalue covers.
  — [Hydratable data](https://svelte.dev/docs/svelte/hydratable)

### Ambiguity / not documented

- **The docs never state `$state.snapshot`'s exact cloning algorithm or type
  coverage.** It is described as "tries to clone", with DOM elements named as the one
  uncloneable example and `toJSON` named as the one special case. Whether it
  round-trips `Map`, `Set`, `Date`, `URL`, class instances, `undefined`, getters, or
  cyclical references is **not documented**. There is no type signature for it in the
  `svelte` module reference (it is a rune, documented only on the `$state` page).
- **It is not documented whether `$state.snapshot`'s output is guaranteed
  structured-cloneable.** The docs only say it is "handy when you want to pass some
  state to … `structuredClone`". Since it returns originals for uncloneable branches,
  its output clearly is *not* guaranteed cloneable in general.
- Nothing documented about **snapshot cost** on a large tree, or about an
  incremental/structural-sharing alternative — so no documented support for an undo
  stack of whole-save snapshots.
- Whether `SvelteMap`/`SvelteSet` survive `$state.snapshot` is **not documented**.
  (They have no documented `toJSON`.)
- No documented statement on whether `JSON.stringify` on a `$state` proxy is safe or
  recommended. Given that proxy reads are transparent it presumably works, but the
  docs say nothing, and the `console_log_state` warning suggests snapshotting first
  is the intended habit.

---

## Q6. SvelteKit as a pure client-side SPA with a separate API origin

### SPA is a first-class, documented project type — with a prominent warning

> "SvelteKit offers configurable rendering… **Single-page apps (SPAs)** exclusively use
> client-side rendering (CSR). You can build single-page apps (SPAs) with SvelteKit.
> As with all types of SvelteKit applications, you can write your backend in SvelteKit
> or another language or framework. **If you are building an application with no
> backend or a separate backend, you can simply skip over and ignore the parts of the
> docs talking about `server` files.**"
>
> — [Project types § Single-page app / Separate backend](https://svelte.dev/docs/kit/project-types)

On a separate backend specifically:

> "If your backend is written in another language such as Go, Java, PHP, Ruby, Rust,
> or C#, there are a couple of ways that you can deploy your application. **The most
> recommended way would be to deploy your SvelteKit frontend separately from your
> backend utilizing `adapter-node` or a serverless adapter.** Some users prefer not to
> have a separate process to manage and decide to deploy their application as a
> single-page app served by their backend server, but **note that single-page apps
> have worse SEO and performance characteristics**."
>
> — [Project types § Separate backend](https://svelte.dev/docs/kit/project-types#Separate-backend)

The SPA page itself opens with an unusually strong caution:

> "**SPA mode has a large negative performance impact** by forcing multiple network
> round trips (for the blank HTML document, then for the JavaScript, and then for any
> data needed for the page) before content can be shown. Unless you are serving the
> app from a local network … this will delay startup… It also harms SEO… And finally,
> **it makes your app inaccessible to users if JavaScript fails or is disabled**."
>
> "You can avoid these drawbacks by **prerendering as many pages as possible** when
> using SPA mode (especially your homepage). **If you can prerender all pages, you can
> simply use static site generation rather than a SPA.** Otherwise, you should strongly
> consider using an adapter which supports server side rendering."
>
> — [Single-page apps](https://svelte.dev/docs/kit/single-page-apps)

### The documented mechanics

1. `export const ssr = false` in `src/routes/+layout.js`.
2. "If you don't have any server-side logic (i.e. `+page.server.js`,
   `+layout.server.js` or `+server.js` files) you can use `adapter-static` to create
   your SPA", configured with a `fallback` option — **in `vite.config.js`** under the
   `sveltekit({ adapter: adapter({ fallback: '200.html' }) })` plugin options.
3. "The `fallback` page is an HTML page created by SvelteKit from your page template
   (e.g. `app.html`) that loads your app and navigates to the correct route." Host-
   dependent (`200.html` on Surge, etc.) — "We recommend avoiding `index.html` if
   possible as it may conflict with prerendering."
4. "Note that the fallback page will always contain **absolute asset paths** (i.e.
   beginning with `/` rather than `.`) regardless of the value of `paths.relative`."
5. Pages can opt back in: `export const prerender = true; export const ssr = true;`
   per route. "You won't need a Node server or server capable of running JavaScript to
   deploy this page."
6. An Apache `.htaccess` rewrite example is given for self-hosting.

— [Single-page apps](https://svelte.dev/docs/kit/single-page-apps)

Related: "SvelteKit has **full support for service workers** allowing you to build
many types of applications such as offline apps and progressive web apps."
— [Project types § Offline app](https://svelte.dev/docs/kit/project-types#Offline-app),
[Service workers](https://svelte.dev/docs/kit/service-workers)
(In SvelteKit 3, `$service-worker` was removed and "Service worker registrations use
`type: 'module'`" — [Migrating to SvelteKit v3](https://svelte.dev/docs/kit/migrating-to-sveltekit-3).)

### Talking to an API on a separate origin — documented options

> "**How do I use a different backend API server?** You can use `event.fetch` to
> request data from an external API server, but be aware that you would need to deal
> with **CORS**, which will result in complications such as generally requiring
> requests to be preflighted resulting in higher latency. **Requests to a separate
> subdomain may also increase latency due to an additional DNS lookup, TLS setup,
> etc.** If you wish to use this method, you may find `handleFetch` helpful."
>
> "**Another approach is to set up a proxy to bypass CORS headaches.** In production,
> you would rewrite a path like `/api` to the API server; for local development, use
> Vite's `server.proxy` option. How to set up rewrites in production will depend on
> your deployment platform. **If rewrites aren't an option, you could alternatively add
> an API route**" (a `+server.js` catch-all that re-fetches). "(Note that you may also
> need to proxy `POST`/`PATCH` etc requests, and forward `request.headers`, depending
> on your needs.)"
>
> — [FAQ § How do I use a different backend API server?](https://svelte.dev/docs/kit/faq#How-do-I-use-a-different-backend-API-server)

Note the tension with the pure-SPA plan: `handleFetch` is a server hook and the
`+server.js` proxy route is server-side logic — **neither is available** in an
`adapter-static` SPA (whose precondition is "no `+page.server.js`,
`+layout.server.js` or `+server.js` files"). In a static SPA the documented options
reduce to: CORS on the API, or a platform-level rewrite, or Vite `server.proxy` in
dev only.

CSRF config moved in v3: `csrf.checkOrigin` → `csrf.trustedOrigins`, which "allows
you to specify external origins that are allowed to make form submissions"; and
"Cross-origin form submissions require a `Content-Type` header". `paths.origin`
"should reflect your app's public-facing origin".
— [Migrating to SvelteKit v3 § Security](https://svelte.dev/docs/kit/migrating-to-sveltekit-3)

### Ambiguity / not documented

- **Nothing documented about an app that is "fully usable with no account and no
  server" as a design pattern.** The docs cover "SPA" (client-rendered, still
  typically fetching from somewhere) and "offline app" (service workers), but there is
  **no documented story for a local-first / no-network data layer**, and no documented
  pattern for swapping one storage implementation for another.
- **No documented guidance on authentication from a static SPA to a separate API
  origin.** The Auth page is about SvelteKit-as-server. Token storage, refresh, and
  cookie-vs-header choices for a cross-origin API are not covered.
- The docs do not say whether `adapter-static` + per-route `prerender = true` can
  coexist cleanly with a root `ssr = false` *and* an API-backed route in practice
  beyond the short "Prerendering individual pages" section.

---

## Summary of documented facts the two deciding tickets can lean on

1. Runes are the documented default for shared and extracted reactive state in
   Svelte 5; stores are retained but explicitly described as having "greatly
   diminished" use cases, with `svelte/store` kept for async streams / manual control
   / RxJS familiarity. Best practices says to prefer classes with `$state` fields
   over stores for cross-component reactivity.
2. `$state` proxies plain objects and arrays **recursively**, stopping at class
   instances and `Object.create` objects. `$state.raw` opts a large, only-ever-
   reassigned subtree out of proxying, and raw state may still contain reactive state.
3. Crossing into plain modules is governed by four documented rules: proxy identity
   ≠ original identity; primitives/destructured values are passed by value (use
   getters, objects, or classes); runes exist only in `.svelte`/`.svelte.js`/
   `.svelte.ts` files; and reassigned `$state` cannot be exported across modules.
4. Module-level state survives client navigation. The documented leak hazard is
   **SSR-specific**, and the docs state outright that with no SSR (and a guarantee of
   none in future) shared-module state is safe. Context is the documented
   SSR-safe alternative — but reassigning context state breaks the link.
5. With `ssr = false`, universal `load` functions always run on the client and may
   return anything, including class instances. `load` should still be pure. `depends`
   + `invalidate` is the documented invalidation hook for non-`fetch` sources.
6. `$state.snapshot` is the documented way out of a proxy; it **silently returns
   originals** for uncloneable branches (dev warning only), and its exact type
   coverage is undocumented.
7. SvelteKit SPA via `ssr = false` + `adapter-static` with a `fallback` page is
   fully documented, with a strong performance/SEO caution and a recommendation to
   prerender what you can. The documented cross-origin-API advice (CORS,
   `handleFetch`, proxy route) partly assumes a server you won't have.

## The biggest documentation gaps found

Ranked by how much they affect the two deciding tickets:

1. **Browser persistence is essentially undocumented.** One sentence in the
   `svelte/store` reference ("you can write your own logic to sync the value to for
   example the `localStorage`") is the whole official story. Nothing on `localStorage`
   or IndexedDB in the SvelteKit docs at all.
2. **No documented pattern for a swappable storage implementation**, nor for a
   local-first / no-server data layer.
3. **`$state.snapshot`'s exact semantics and type coverage are unspecified**, which
   matters because both the local-storage implementation and the undo feature depend
   on a total, structured-cloneable snapshot.
4. **No documented sizing guidance** for deep proxying, snapshotting, or the
   `$state` vs `$state.raw` cut point on a graph of this shape.
5. **No documented preference** between reading the save in a universal `load` and
   holding it in a module/context tree at the app shell. The docs give the
   constraints, not the choice — which is exactly what the two deciding tickets have
   to settle.
6. **No documented auth story** for a static SPA against a separate API origin.

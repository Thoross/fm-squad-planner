# fm-squad-planner-client

The client half of FM Squad Planner — a squad-depth planning companion for
Football Manager. SvelteKit single-page app; the API is a separate deployment
in [`fm-squad-planner-server`](https://github.com/Thoross/fm-squad-planner-server).

Issues, specs and the wayfinder maps live outside this repo, in the Obsidian
vault at `$FM_VAULT`. See `CLAUDE.md`.

## Toolchain

Node is pinned in `mise.toml`. With [mise](https://mise.jdx.dev) installed:

```sh
mise install && npm install
```

## Commands

| Command             | What it does                                            |
| ------------------- | ------------------------------------------------------- |
| `npm run dev`       | Dev server                                              |
| `npm run build`     | Static build into `build/` (SPA, `index.html` fallback) |
| `npm run preview`   | Serve the production build                              |
| `npm run check`     | `svelte-check` against `tsconfig.json`                  |
| `npm run lint`      | Prettier check + ESLint                                 |
| `npm run format`    | Prettier write                                          |
| `npm run test:unit` | Vitest — a node project and a browser-mode project      |
| `npm run test:e2e`  | Playwright against the production build                 |
| `npm test`          | Both of the above                                       |
| `mise run link`     | Use the sibling `fm-squad-planner-shared` checkout      |
| `mise run unlink`   | Go back to the published shared package                 |

Vitest runs two projects: `server` (node, `*.test.ts` / `*.spec.ts`) and
`client` (real Chromium via `vitest-browser-svelte`, `*.svelte.test.ts` /
`*.svelte.spec.ts`). Playwright matches `**/*.e2e.ts`.

## The shared rules are a package

Validation lives in `@thoross/fm-squad-planner-shared` — Groups A and B, the
closed vocabularies, the entity types and the FM role catalogue — because the
API applies the same rules and a copy per repo would drift. See
`docs/adr/0001-shared-seam.md`.

It is **private, on GitHub Packages**, and **pinned exactly** (no `^`): the two
deployments install at different times, and a range would let the two halves
apply different rule sets. Installing it needs a classic PAT with
`read:packages` in your own `~/.npmrc`. CI needs none: the client builds in
GitHub Actions, which installs the package with its own `GITHUB_TOKEN` because
the package grants this repo read access, and Cloudflare only receives the
finished `build/`. See `docs/adr/0011-client-hosting.md`.

`mise run link` swaps in a sibling checkout for local iteration — run
`npm run watch` there, since the package ships compiled output — and
**`mise run unlink` before testing a deploy**, because a link is invisible and
is never committed.

## Shapes worth knowing

- **No `svelte.config.js`.** SvelteKit 3 config, including the adapter, lives in
  the `sveltekit()` plugin in `vite.config.ts`.
- **`#lib`, not `$lib`** — declared in `package.json`'s `imports`.
- **`$app/state`, not `$app/stores`**; `$app/env`, not `$app/environment`.
- **Dark mode** is a custom `dark:` variant in `src/routes/layout.css`: it
  follows the OS preference, and `data-theme="light"|"dark"` on `<html>`
  overrides it. No JavaScript, so no flash of the wrong theme.

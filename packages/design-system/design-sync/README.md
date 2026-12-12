# design-sync

The Claude Design mirror of this design system, for Svelte. It follows the
same idea as Claude Code's `/design-sync` for React libraries (a compiled,
self-rendering copy of the components, checked against Storybook), built
here by our own scripts because the components are shadcn-svelte, not React.

## What's here

| File                    | What it does                                                                                                               |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `examples.ts`           | Every component the mirror shows and its examples, written once.                                                           |
| `gen-stories.ts`        | `npm run stories`: writes `stories/<Component>.stories.ts` from the examples.                                              |
| `entry.ts`, `runtime/`  | The bundle: every component in `src/lib/index.ts`, Svelte compiled in, on `window.FMSP`, plus the `data-fm` mount runtime. |
| `vite.mirror.config.ts` | Builds the bundle as one classic script (IIFE).                                                                            |
| `mirror.css`            | The stylesheet: `src/styles.css` plus the layout utilities a page may use (`@source inline`).                              |
| `build.ts`              | `npm run mirror`: writes `mirror/project/` in the Design System artifact's layout.                                         |
| `target.json`           | The artifact the mirror publishes to, and its index's fixed keys.                                                          |
| `publish.ts`            | `npm run mirror:plan -- <listing> [<index>]`: the publish calls, from the artifact's file listing and index.               |
| `check.ts`              | `npm run mirror:check`: screenshots each story and its mirror render in both themes and grades the pair.                   |
| `conventions.md`        | The mirror's README: how to use the library in a page, then the brand book.                                                |
| `docs/<Component>.md`   | Extra guidance for a component's README.                                                                                   |
| `token-notes.json`      | Usage notes for the tokens, carried from the hand-written design system.                                                   |
| `flags-inline.ts`       | The mirror's flags, compiled into the bundle (the page blocks images from other hosts).                                    |

## How a page uses it

The bundle mounts the real Svelte components into placeholders:

```html
<div data-fm="Card">
  <div data-fm="CardHeader"><div data-fm="CardTitle">Season 2027/28</div></div>
  <div data-fm="CardContent">
    <div data-fm="Button" data-props='{"variant":"outline"}'>Advance Season</div>
  </div>
</div>
```

Children are moved in as real DOM, and a nested placeholder mounts with its
parent's Svelte context, so compound parts (a `RadioGroupItem` in its
`RadioGroup`) work as they do in a `.svelte` file. Props are JSON, so
callbacks can't be passed.

## Syncing

```bash
npm run stories          # after editing examples.ts
npm run build-storybook
npm run mirror
npm run mirror:check     # read mirror/check/report.md; look at every "close"
```

Then publish to the design system artifact named in `target.json`
(https://claude.ai/artifact/DQ8kcNqf6P7Wk6eo2ypSmD). In Claude Code, ask it
to sync the mirror. The project skill `.claude/skills/mirror-sync` runs all
of this:

1. Artifact `list` with `scope: "files"` on that URL, saved to
   `mirror/listing.txt`, and Artifact `read` of its
   `project/design-system.json`, saved to a file.
2. `npm run mirror:plan -- mirror/listing.txt <saved index>` writes
   `mirror/publish.json`. It lists the files whose sha256 differs, nulls for
   cards the mirror no longer writes, and the calls, with
   `project/design-system.json` last. The index is compared without
   `lastChange.at`, so a new commit alone still sends it.
3. One Artifact publish per call, `root` set to `mirror/`.

`npm run mirror` writes the index from `target.json`. Its `"editing": "code"`
keeps the page read-only and says it's synced from code. `lastChange` names
the commit (`-dirty` if uncommitted) and the note (`MIRROR_NOTE`, else the
commit subject). The mirror also writes `tokens.css`, since a page synced from
code never compiles it. The page generates `manifest.json` and the `api/`
cards itself. `project/archived/` holds the hand-made system's leftovers, and
the plan never removes it.

## Adding a component

1. Add it with `npx shadcn-svelte@1.8.1 add <name>`, and rewrite the CLI's
   `#lib/…/index.js` imports to `.ts`.
2. Export it from `src/lib/index.ts`. The bundle registers every PascalCase
   export, so anything not exported never reaches the mirror.
3. Add its examples to `examples.ts` (at most six stories), and a
   `docs/<Name>.md` if it needs guidance.
4. Run the four commands above.

## Grades and what they mean

- **Everything unstyled**: `bundle.css` is missing tokens, or a stylesheet
  was imported with `url()`.
- **Components fine, layout around them collapses**: the class isn't in
  `mirror.css`'s `@source inline` list; add it there and to the utilities
  named in `conventions.md`.
- **Wrong fonts**: a font isn't in `build.ts`'s font list, so `tokens.json`
  doesn't name its file.
- **Unmounted placeholders or console errors**: a `data-fm` name that isn't
  exported, or props the component rejects.

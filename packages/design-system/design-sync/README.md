# design-sync

Written-once sources for the design system's documentation. The folder once
also built the Claude Design mirror; that mirror is retired, and the design
home is the FM Squad Planner Figma file.

| File                  | What it does                                                                  |
| --------------------- | ----------------------------------------------------------------------------- |
| `examples.ts`         | Every component's examples, written once.                                     |
| `gen-stories.ts`      | `npm run stories`: writes `stories/<Component>.stories.ts` from the examples. |
| `conventions.md`      | The brand book: rules, content, colour, type, space, focus, motion and icons. |
| `docs/<Component>.md` | Extra guidance for a component.                                               |
| `token-notes.json`    | Usage notes for the tokens in `src/lib/design-system/tokens.css`.             |

After editing `examples.ts`, run `npm run stories`.

# Context — fm-squad-planner-client

The browser half of FM Squad Planner, a squad-depth planning companion for
Football Manager. SvelteKit SPA; the API is a separate repo and a separate
deployment: `fm-squad-planner-server`.

Product behaviour is decided in the vault note `FM Squad Planner — Design`.
Client decisions are tracked in `Client Issues/client-half/map.md` in the same
vault (see `docs/agents/issue-tracker.md`), and architectural decisions land in
`docs/adr/`.

## Glossary

The domain vocabulary is **shared with the server** and lives in the vault:

```
/Users/brendanbetts/Documents/FM Squad Planner/FM Squad Planner — Glossary.md
```

Read it before naming a domain concept here, and use its terms verbatim — in
code, component names, tests and UI copy. If a term needs adding or changing,
edit that note — not a copy in this repo — so both halves move together.

This file holds only what is specific to the client half.

## Client-side notes on shared terms

Where the glossary's terms land in this codebase. The definitions themselves
are the glossary's. Empty for now — add an entry when a decision here gives a
shared term a client-specific shape (which store owns it, how it is rendered,
what the storage interface calls it).

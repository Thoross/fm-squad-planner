# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **the shared glossary** — `$FM_VAULT/FM Squad Planner — Glossary.md`, the domain vocabulary shared by `fm-squad-planner-client` and `fm-squad-planner-server`. **This package is where that vocabulary becomes code**, so read it before naming anything exported: a synonym introduced here reaches both halves.
- **the consumers' ADRs**, which hold the decisions that shaped this package — there is no `docs/adr/` here. `docs/adr/0001-shared-seam.md` in `fm-squad-planner-client` is the one to start from; server ADRs 0001 and 0002 own the DDL this package's vocabularies and entity shapes mirror.
- **`CLAUDE.md`** at this repo's root, for the three rules that bind a change here.

There is no `CONTEXT.md` in this repo: it would duplicate the consumers' ADRs.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

Single-context repo (most repos):

```
/
├── CONTEXT.md
├── docs/adr/
│   ├── 0001-event-sourced-orders.md
│   └── 0002-postgres-for-write-model.md
└── src/
```

Multi-context repo (presence of `CONTEXT-MAP.md` at the root):

```
/
├── CONTEXT-MAP.md
├── docs/adr/                          ← system-wide decisions
└── src/
    ├── ordering/
    │   ├── CONTEXT.md
    │   └── docs/adr/                  ← context-specific decisions
    └── billing/
        ├── CONTEXT.md
        └── docs/adr/
```

## Use the glossary's vocabulary

The glossary is **not in this repo**. It is the vault note `FM Squad Planner — Glossary.md`, shared with the other half of the project, because the two repos model one domain and a copy per repo would drift. Its path contains spaces — quote it in shell commands.

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined there. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal — either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

**Where an edit goes.** A term, or a rule that binds both halves, is edited in the vault glossary — never copied into this repo. Something true only of this half (a storage shape, a component, a constraint mechanism) goes under the repo's `CONTEXT.md` as a note on the shared term. A term that needs a different definition per half is a smell: it usually means two concepts sharing one word.

If the vault path is refused by a tool because it is outside the working directory, say so rather than writing a local glossary instead.

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders) — but worth reopening because…_

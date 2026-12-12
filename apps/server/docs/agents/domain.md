# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`CONTEXT.md`** at the repo root, or
- **`CONTEXT-MAP.md`** at the repo root if it exists — it points at one `CONTEXT.md` per context. Read each one relevant to the topic.
- **the shared glossary** — `$FM_VAULT/FM Squad Planner — Glossary.md`, the domain vocabulary shared by `fm-squad-planner-client` and `fm-squad-planner-server`. The repo's `CONTEXT.md` points at it and holds only repo-specific notes.
- **`docs/adr/`** — read ADRs that touch the area you're about to work in. In multi-context repos, also check `src/<context>/docs/adr/` for context-scoped decisions.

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

## Keep the design note true

`$FM_VAULT/FM Squad Planner — Design.md` is the single product source for both halves, and both repos' issue maps send every session to read it. **An ADR that adds or changes behaviour the design note states amends the note in the same session.**

- **Rewrite, then point.** Rewrite the stale passage so it reads true today, then add one italic line under it: `*Amended <YYYY-MM-DD> — <client|server> ADR NNNN.*`. Drop the old wording; the ADR records what it replaced and why. No strikethrough, and no original text with a patch beneath it.
- **Product rules, not technical detail.** State a user-visible rule in a sentence. Technical detail appears in the note only as a pointer to the ADR, so a decision still lives in one place.
- **Status.** Set the note's header to `Status: Amended <date>, pending approval` and update `Last amended:`. Only the author marks it Approved.
- **The vault isn't version-controlled.** Keep a copy of the note from before the edit outside the vault, and give the author the diff.

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders) — but worth reopening because…_

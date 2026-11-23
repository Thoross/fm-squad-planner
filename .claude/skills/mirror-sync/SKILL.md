---
name: mirror-sync
description: Sync this design system to its Claude Design artifact (https://claude.ai/artifact/DQ8kcNqf6P7Wk6eo2ypSmD). Use when the user asks to sync, publish or update the design system in Claude Design, or runs /design-sync in this repo. The bundled /design-sync converter is for React libraries; this repo is shadcn-svelte and has its own pipeline.
---

# Sync the mirror to the design system artifact

The target is fixed: `design-sync/target.json` holds its URL and the index's
fixed keys. Never create a new artifact or a claude.ai/design project. The
artifact is `"editing": "code"`, so it is changed only by this sync.

## 1. Build and grade

```bash
npm run stories
npm run build-storybook
npm run mirror          # MIRROR_NOTE="…" sets lastChange.note; default: the commit subject
npm run mirror:check
```

Read `mirror/check/report.md`. Look at the screenshot pair of every `close`
and `mismatch` (`mirror/check/<Name>-<n>-<theme>-{story,mirror}.png`). A
mismatch is not published: fix it (design-sync/README.md, "Grades and what
they mean") and rerun, or stop and tell the user. A `close` you judge to be
the same render is fine; say which ones in the report.

`npm run mirror` stamps the index with the commit's short sha, plus `-dirty`
when the worktree has changes. Publish from a committed tree unless the user
says otherwise.

## 2. Plan

1. Artifact `list`, `scope: "files"`, `url` from target.json. Save the
   listing's lines as they are to `mirror/listing.txt`.
2. Artifact `read` of `project/design-system.json` on the same url, and note
   where the result says it saved the file.
3. `npm run mirror:plan -- mirror/listing.txt <that saved index>`. It writes
   `mirror/publish.json`. The plan compares sha256 prefixes and lists only
   files that changed, the paths to remove (cards the mirror no longer
   writes) and the calls in order, with the index last. It also compares the
   two indexes without `lastChange.at`, so a sync whose only change is the
   commit still sends the index (`indexChanged: true`, one call).
4. `upToDate: true` means the artifact already matches. Say so and stop.
5. Removals go out without a prompt only when each one is a component the
   code dropped or renamed. Anything else in `removed` (a file someone added
   on the page) means asking the user first.

## 3. Publish

For each entry in `calls`, in order, one Artifact publish:
`url` = plan.url, `root` = plan.root, `file_path` = call.file_path,
`files` = call.files (omit when empty). Pass no `capabilities` and no
`contract`. The last call is the index on its own.

A call refused because the artifact changed since the listing: list again,
re-plan, and resume. A second refusal, or any failure that persists, means
STOP before the index call (the index must only ever describe a fully sent
state) and tell the user what was sent.

## 4. Report

Give the artifact link, the commit synced (the index's `lastChange.via`),
counts from the plan (sent, new, removed), and the grades from the report.

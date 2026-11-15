# fm-squad-planner-server

## Setup

```sh
mise run setup   # points git at the repo's committed hooks
```

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/);
see `docs/agents/commit-conventions.md`.

## Run locally

The server needs `DATABASE_URL` set, and it refuses to start under a role that bypasses RLS (ADR 0016).

```sh
npm install
npm run dev
```

It listens on `PORT` (default 8080), so open http://localhost:8080.

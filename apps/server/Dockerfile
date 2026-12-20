# syntax=docker/dockerfile:1
# Build from the repo root: docker build -f apps/server/Dockerfile .

ARG NODE_VERSION=26.15.1

# Every workspace's package.json, which npm ci needs to check the lockfile.
FROM scratch AS manifests
COPY package.json package-lock.json .npmrc /
COPY packages/shared/package.json /packages/shared/
COPY packages/design-system/package.json /packages/design-system/
COPY apps/client/package.json /apps/client/
COPY apps/server/package.json /apps/server/

# 1. Install the server's and shared's dependencies, dev included, for the build.
# --ignore-scripts skips the root prepare, which builds shared before its
# source is here and installs git hooks.
FROM node:${NODE_VERSION}-alpine AS deps
WORKDIR /app
COPY --from=manifests / ./
RUN npm ci --ignore-scripts --include-workspace-root \
    -w @thoross/fm-squad-planner-shared -w fm-squad-planner-server

# 2. Build shared, then compile the server against it.
FROM deps AS build
COPY vite.config.ts ./
COPY packages/shared ./packages/shared
COPY apps/server/tsconfig.json ./apps/server/
COPY apps/server/src ./apps/server/src
RUN npm run build -w @thoross/fm-squad-planner-shared \
 && npm run build -w fm-squad-planner-server

# 3. Install production dependencies only. npm ci installs every workspace
# even with -w, so cut the root manifest down to shared and the server and let
# npm install take their versions from the lockfile.
FROM node:${NODE_VERSION}-alpine AS prod-deps
WORKDIR /app
COPY --from=manifests /package.json /package-lock.json /.npmrc ./
COPY --from=manifests /packages/shared ./packages/shared
COPY --from=manifests /apps/server ./apps/server
RUN node -e "const fs = require('fs'); const p = JSON.parse(fs.readFileSync('package.json')); \
      p.workspaces = ['packages/shared', 'apps/server']; delete p.devDependencies; delete p.scripts; \
      fs.writeFileSync('package.json', JSON.stringify(p))" \
 && npm install --omit=dev --ignore-scripts --no-audit --no-fund \
 && npm cache clean --force

# 4. Runtime image: no compiler, no dev dependencies. node_modules links
# @thoross/fm-squad-planner-shared to packages/shared, so its dist comes too.
FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app ./
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/apps/server/dist ./apps/server/dist
WORKDIR /app/apps/server
USER node
EXPOSE 8080
# The API server is the default entrypoint. A 384 MiB heap fits the 512 MiB
# instance: ~80 MiB of baseline plus 3 large bodies being parsed (ADR 0024 §6).
CMD ["node", "--max-old-space-size=384", "dist/index.js"]
# The sweep job runs with: docker run --entrypoint node <image> dist/sweep.js

# syntax=docker/dockerfile:1

ARG NODE_VERSION=26

# 1. Install every dependency, including dev, for the build.
FROM node:${NODE_VERSION}-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
# The PAT lives only in this mount. It is never written to a layer.
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc \
    npm ci

# 2. Compile TypeScript.
FROM deps AS build
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# 3. Install production dependencies only.
FROM node:${NODE_VERSION}-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc \
    npm ci --omit=dev && npm cache clean --force

# 4. Runtime image: no compiler, no dev dependencies, no credentials.
FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 8080
# The API server is the default entrypoint. A 384 MiB heap fits the 512 MiB
# instance: ~80 MiB of baseline plus 3 large bodies being parsed (ADR 0024 §6).
CMD ["node", "--max-old-space-size=384", "dist/index.js"]
# The sweep job runs with: docker run --entrypoint node <image> dist/sweep.js
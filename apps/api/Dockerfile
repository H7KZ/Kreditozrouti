FROM node:24.24.0-alpine3.25@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS base
RUN apk add --no-cache curl
RUN npm install -g pnpm@12.29.0 turbo@2.11.16

FROM base AS pruner
WORKDIR /app
COPY . .
RUN turbo prune @kreditozrouti/api --docker

FROM base AS installer
WORKDIR /app
COPY --from=pruner /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=pruner /app/out/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=pruner /app/.pnpmfile.cjs ./.pnpmfile.cjs
COPY --from=pruner /app/out/json/ .
RUN pnpm install --frozen-lockfile

FROM base AS builder
WORKDIR /app
COPY --from=installer /app/node_modules ./node_modules
COPY --from=pruner /app/out/full/ .
COPY --from=pruner /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=pruner /app/out/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=pruner /app/.pnpmfile.cjs ./.pnpmfile.cjs
RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@kreditozrouti/api
RUN pnpm --filter=@kreditozrouti/api --prod deploy --legacy /app/deploy

FROM node:24.24.0-alpine3.25@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runner
RUN apk add --no-cache curl && \
    addgroup -S api && \
    adduser -S api -G api
WORKDIR /app
COPY --from=builder --chown=api:api /app/deploy .
# Node looks up host names on these threads. While Redis is gone, each of its dozen connections holds one for seconds, and with
# the usual four there is none left to find MySQL.
ENV UV_THREADPOOL_SIZE=32
# The running build, reported as app_build_info{version,commit}. Last, so it never busts a cached layer.
ARG APP_VERSION=unknown
ARG GIT_SHA=unknown
ENV APP_VERSION=$APP_VERSION GIT_SHA=$GIT_SHA
USER api
EXPOSE 80
CMD ["node", "--require", "./dist/apps/api/src/telemetry.js", "dist/apps/api/src/index.js"]

FROM node:24.24.0-alpine3.25@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS base
RUN apk add --no-cache curl
RUN npm install -g pnpm@12.29.0 turbo@2.11.16

FROM base AS pruner
WORKDIR /app
COPY . .
RUN turbo prune @kreditozrouti/mcp --docker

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
RUN pnpm turbo run build --filter=@kreditozrouti/mcp
RUN pnpm --filter=@kreditozrouti/mcp --prod deploy --legacy /app/deploy

FROM node:24.24.0-alpine3.25@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runner
RUN apk add --no-cache curl && \
    addgroup -S mcp && \
    adduser -S mcp -G mcp
WORKDIR /app
COPY --from=builder --chown=mcp:mcp /app/deploy .
# The running build, reported by /health. Last, so it never busts a cached layer.
ARG APP_VERSION=unknown
ARG GIT_SHA=unknown
ENV APP_VERSION=$APP_VERSION GIT_SHA=$GIT_SHA
USER mcp
EXPOSE 3000
CMD ["node", "dist/index.js"]

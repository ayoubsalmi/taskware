FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
WORKDIR /app

COPY pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/core/package.json ./packages/core/
COPY apps/worker/package.json ./apps/worker/
COPY apps/mcp/package.json ./apps/mcp/
COPY apps/web/package.json ./apps/web/
COPY examples/demo-api/package.json ./examples/demo-api/

RUN pnpm install --frozen-lockfile=false

COPY packages ./packages
COPY apps ./apps
COPY examples ./examples

RUN pnpm --filter @taskware/core build \
 && pnpm --filter @taskware/worker build \
 && pnpm --filter @taskware/mcp build \
 && pnpm --filter @taskware/demo-api build \
 && pnpm --filter @taskware/web build \
 && chown -R node:node /app

FROM base AS worker
USER node
CMD ["node", "apps/worker/dist/index.js"]

FROM base AS mcp
USER node
EXPOSE 3002
CMD ["node", "apps/mcp/dist/http.js"]

FROM base AS demo-api
USER node
EXPOSE 4001
CMD ["node", "examples/demo-api/dist/index.js"]

FROM node:22-alpine AS web
WORKDIR /app
ENV NODE_ENV=production
COPY --chown=node:node --from=base /app/apps/web/.next/standalone ./
COPY --chown=node:node --from=base /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# Mira review bot — two images from one build:
#   target core   → api | orchestrator (no git, no model SDKs, no Cursor CLI)
#   target worker-api → the stateless model worker (git + SDKs, no pg)
# See docs/05-operations/deployment.md §2.

FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# ── core: api | orchestrator ───────────────────────────────────────
FROM node:26-bookworm-slim AS core
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev \
  && rm -rf node_modules/openai node_modules/@anthropic-ai/sdk node_modules/@cursor/sdk node_modules/@opencode/sdk
COPY --from=build /app/dist ./dist
COPY locales ./locales
COPY deploy/entrypoint.sh ./deploy/entrypoint.sh
RUN chmod +x deploy/entrypoint.sh && mkdir -p /data
ENV MIRA_DB_PATH=/data/mira.db HEALTH_PORT=8080
EXPOSE 8080
ENTRYPOINT ["/app/deploy/entrypoint.sh"]

# ── worker: stateless model execution ───────────────────────────────────────
FROM node:26-bookworm-slim AS worker-api
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional
COPY --from=build /app/dist ./dist
COPY harness ./harness
COPY schema ./schema
RUN mkdir -p /work
ENV WORKSPACE_ROOT=/work
ENTRYPOINT ["node", "dist/entrypoints/worker/main.js"]

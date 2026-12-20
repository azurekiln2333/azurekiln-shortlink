# ---- Build stage: install every workspace dependency, then compile both apps ----
FROM node:22-bookworm-slim AS builder
WORKDIR /app

ENV npm_config_fund=false \
    npm_config_audit=false

# Manifests first so the dependency layer is cached across source edits.
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY frontend/package.json ./frontend/package.json
RUN npm ci

# Build the Vue SPA into frontend/dist and the server into server/dist.
COPY server ./server
COPY frontend ./frontend
RUN npm run build

# Drop dev dependencies (typescript, vitest, vite, vue-tsc, ...) from the tree.
FROM builder AS prod-deps
RUN npm prune --omit=dev

# ---- Runtime stage: production dependencies plus the two build outputs ----
FROM node:22-bookworm-slim AS runtime

# Safe built-in defaults; every value stays overridable from .env / compose.
# PORT must match the container side of the compose port mapping below.
ENV NODE_ENV=production \
    PORT=80 \
    APP_DEBUG=0 \
    APP_INSTALL_LOCK=0 \
    TRUST_PROXY=1 \
    ALLOW_LEGACY_ADMIN_LOGIN=0 \
    SHORTNY_DB_HOST=host.docker.internal \
    SHORTNY_DB_PORT=3306 \
    SHORTNY_ANALYTICS_ENABLED=1 \
    SHORTNY_ANALYTICS_RETENTION_DAYS=180

WORKDIR /app

# The runtime image only needs express/mysql2/bcryptjs and friends.
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/package.json ./package.json
COPY --from=builder /app/server/package.json ./server/package.json
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/frontend/dist ./frontend/dist

# Installer SQL and logos are read from REPO_ROOT at runtime, so ship just these.
COPY install/shortny.sql install/shortny-upgrade.sql ./install/
COPY img/logo-light.png img/logo-dark.png ./img/

EXPOSE 80

# Node's built-in fetch keeps the probe dependency-free (no curl/wget in slim).
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 80) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/dist/index.js"]

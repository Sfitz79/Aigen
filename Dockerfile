# ---- Build stage ----
FROM node:20-alpine AS builder
WORKDIR /app

# Install build deps (ffmpeg for media composition is pulled at runtime on host)
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ENV NODE_ENV=production
# .next is gitignored, so build inside the image
RUN npm run build

# ---- Runtime stage ----
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV HTTPS_PORT=3443

# The app uses a custom server (server.js) with self-signed certs and auto-pilot.
# It launches Ollama/ComfyUI locally via .env.local backends; on a server those
# must point at reachable endpoints (see deployment/.env.example).
COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/server.js ./
COPY --from=builder /app/next.config.mjs ./
COPY --from=builder /app/jsconfig.json ./

# Runtime config (fill from deployment/.env.example, never commit secrets)
COPY --from=builder /app/.env.example /app/.env.example

EXPOSE 3000 3443

# Healthcheck
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/ || exit 1

CMD ["node", "server.js"]

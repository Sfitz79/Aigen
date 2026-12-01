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

# MEASURED 2026-10-03: this step did not exist, and a build that emitted NO
# client bundles still produced a "successful" image. The failure only surfaced
# later as a container crash-loop:
#
#   Error: Could not find a production build in the '.next' directory
#   Failed to load chunk /_next/static/chunks/117p8fv7mek21.js from module 64893
#
# The symptom is deeply misleading: the page HTML is served fine (200) and the
# panel APIs all answer 200, so it reads as "the panels are broken" or "the data
# is missing" rather than "this image contains no JavaScript". Chasing it as a
# data or wiring bug costs hours.
#
# So the build is now asserted, not trusted. next build can exit 0 while leaving
# .next/static absent (a Turbopack emit failure, an OOM kill during emit, or an
# interrupted build), and nothing downstream noticed.
#
# If this ever fires, the build is genuinely broken - read the npm output above
# it. Do not delete the check to get a deploy through.
RUN test -f /app/.next/BUILD_ID \
 && test -d /app/.next/static/chunks \
 && test -n "$(ls -A /app/.next/static/chunks 2>/dev/null)" \
 || (echo "FATAL: next build did not emit a client bundle."; \
     echo "  .next contents:"; ls -la /app/.next 2>/dev/null || echo "  (no .next at all)"; \
     echo "  This image would crash-loop at runtime with an empty .next."; \
     exit 1)
# A successful build can still emit CSS with unprocessed Tailwind directives.
RUN grep -qF '.w-10{' /app/.next/static/css/*.css \
 && ! grep -qE '@tailwind[[:space:]]' /app/.next/static/css/*.css \
 || (echo "FATAL: next build did not compile Tailwind CSS."; exit 1)
RUN echo "Build OK: $(ls -A /app/.next/static/chunks | wc -l) client chunk(s) emitted."

# ---- Runtime stage ----
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV HTTPS_PORT=3443

# tzdata - REQUIRED for TZ to mean anything.
#
# Measured 2026-10-06: the container had TZ declared in compose but empty at
# runtime, and /usr/share/zoneinfo did not exist at all. Alpine ships no tzdata,
# so Node could not resolve Europe/London and fell back to UTC - every
# server-side timestamp was an hour behind the owner's wall clock, and the
# 00:00-06:00 content window in auto-campaign fired an hour early.
#
# A timezone in the environment is only a NAME. Without the zone database there
# is nothing to resolve it against, so this is not optional decoration.
#
# ffmpeg + font-dejavu - REQUIRED for the Master Video Maker.
#
# Measured 2026-10-19: `which ffmpeg` in aigen_app found nothing and
# /usr/share/fonts did not exist, so every advert mux (and every storyboard
# caption burn) failed inside the container while the panels looked healthy.
# Alpine's ffmpeg package includes ffprobe; font-dejavu supplies the
# DejaVuSans-Bold.ttf that drawtext needs for burned-on captions.
# PHP CLI and Laravel extensions let the product QC job lint and boot AI Builder.
#
# php84-simplexml added 2026-12-01: it is a SEPARATE Alpine package from
# php84-xmlreader/php84-dom, and without it the PcBuilder supplier-feed importer
# dies at the first XLSX with
#   Call to undefined function App\Services\simplexml_load_string()
# That file is what parses the FiveTech workbook, so the daily feed chain could
# never have completed in this image even with the correct mount and paths.
RUN apk add --no-cache tzdata ffmpeg font-dejavu \
    php84 php84-ctype php84-dom php84-fileinfo php84-iconv php84-intl \
    php84-mbstring php84-openssl php84-pdo php84-pdo_pgsql php84-pdo_sqlite \
    php84-session php84-simplexml php84-tokenizer php84-xmlreader php84-zip \
 && ln -sf /usr/bin/php84 /usr/local/bin/php

# The app uses a custom server (server.js) with self-signed certs and auto-pilot.
# It launches Ollama/ComfyUI locally via .env.local backends; on a server those
# must point at reachable endpoints (see deployment/.env.example).
COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/server.js ./
COPY --from=builder /app/next.config.mjs ./
# Runtime rebuilds need the same stylesheet configuration as the builder.
COPY --from=builder /app/postcss.config.mjs /app/tailwind.config.js ./
COPY --from=builder /app/jsconfig.json ./

# MEASURED 2026-10-03: the runtime image had NO application source. `src/`,
# `scripts/` and `docs/` were never copied, so the container contained only the
# build output, node_modules and server.js.
#
# That silently broke the R&D auto-implement lane. The app engineer applies a
# patch to a source file and then calls verifyBuild(), which runs the real Next
# build. Inside the container that build failed with:
#
#   Error: Couldn't find any `pages` or `app` directory.
#
# which verifyBuild() correctly reported as a failure, so every patch was rolled
# back and each finding got a 24h refusal cooldown. The UI then showed them as
# "approved and ready" while the engineer reported "awaiting CEO sign-off" -
# because it was not awaiting sign-off, it was cooling down after two silent
# rollbacks.
#
# PRODUCTS[].srcRoots and safeRoots in src/lib/productControl.js also reference
# src/, scripts/ and public/content, none of which existed in the image.
#
# Copy the source in. This costs image size and buys the whole self-improvement
# lane back. Do NOT exclude src/ to save space - it silently disables the
# feature while every surface still looks configured.
COPY --from=builder /app/src ./src
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/docs ./docs
COPY --from=builder /app/workflows ./workflows

# MEASURED 2026-10-03: .agents/ was also missing, and it is not cosmetic.
# src/lib/agents.js resolves AGENTS_DIR to process.cwd()/.agents, and
# /api/agents returns listAgents() from there. With the directory absent the
# endpoint answered 200 with an EMPTY array - 25 bytes:
#
#   local      {"ok":true,"agents":[]}                      25 bytes
#   production {"ok":true,"agents":[...27 definitions...]}  131,706 bytes
#
# So every agent panel reported "no agents" and every agent-backed action was
# dead, while the endpoint stayed perfectly healthy - a 200 with nothing in it,
# which is the same silent-zero shape as the Ops Centre panels.
#
# 27 agent definitions ship in .agents/ and are the seed the app runs on.
COPY --from=builder /app/.agents ./.agents
COPY --from=builder /app/opencode.json ./opencode.json

# The image must be able to verify a build, so fail the BUILD if the source
# needed for that is absent - the same reasoning as the .next/static assertion.
RUN test -d /app/src/app || (echo "FATAL: /app/src/app missing - the app engineer cannot verify patches."; exit 1)
# And fail if the agent seed is missing, rather than shipping an empty
# /api/agents for someone to discover in the UI.
RUN test -n "$(ls -A /app/.agents/*.md 2>/dev/null)" \
  || (echo "FATAL: /app/.agents has no agent definitions - /api/agents would serve an empty list."; exit 1)

# Runtime config (fill from deployment/.env.example, never commit secrets)
COPY --from=builder /app/.env.example /app/.env.example

EXPOSE 3000 3443

# Healthcheck.
#
# MEASURED 2026-10-03: this was a bare page fetch, which returns 200 from an
# image with NO client bundles - every script then 500s and no panel renders.
# So the gate now checks that a real JS chunk is served, not just that the page
# answers. Same lesson as the pc-builder deploy gate, which passed www.pctechguy.app
# while it served 404s for every component image.
HEALTHCHECK --interval=30s --timeout=8s --start-period=45s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/ >/dev/null 2>&1 \
   && CHUNK=$(ls /app/.next/static/chunks/*.js 2>/dev/null | head -1) \
   && wget -qO- "http://127.0.0.1:3000/_next/static/chunks/$(basename "$CHUNK")" >/dev/null 2>&1 \
   || exit 1

CMD ["node", "server.js"]

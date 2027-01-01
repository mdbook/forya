# Node 24.24.0 is the 2026-12-07 security release; it keeps the Brotli fix for CVE-2026-111497.
FROM node:24.24.0-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24.24.0-alpine
WORKDIR /app
# Patch the base's Alpine packages, and drop npm (which bundles its own `tar`) and
# corepack: nothing calls them at run time, the server is plain `node build` (0.19.1).
RUN apk upgrade --no-cache && \
	rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
		/usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
# Build provenance (0.5.4): CI passes the commit SHA via `--build-arg BUILD_SHA`;
# baked as a runtime ENV so config.ts can surface it in the DEBUG_PLAYBACK overlay
# (`build=<sha8>`). Empty for a plain local build. Diagnostic only — never affects
# behaviour; the overlay that reads it is itself dark by default.
ARG BUILD_SHA=""
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 VIDEO_DIR=/srv/videos FEED_NAME=feed BUILD_SHA=$BUILD_SHA
# ffmpeg/ffprobe for the optional poster + metadata subsystem (0.5). Only ever
# spawned when DATA_DIR is set; without it the feature is fully dark (the binary
# is then just dead weight — acceptable for one image across all configs). ffmpeg
# floats within the alpine branch — do NOT apk-pin it (alpine keeps only the
# latest build per branch, so a pin breaks when the repo rolls).
# Require patched system Brotli too: upgrade a lagging base or fail the build
# if its Alpine repositories cannot provide the fix. This is a floor, not a pin.
RUN apk add --no-cache --upgrade ffmpeg 'brotli-libs>=1.2.1-r0' && mkdir -p /data && chown node:node /data
COPY --from=build /app/build ./build
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
# /srv/videos = the read-only source. /data = forya's OPTIONAL writable cache for
# generated posters/metadata (DATA_DIR, 0.5) — a fresh named volume inherits
# /data's `node` ownership; a bind mount is the operator's to chown 1000:1000.
# DATA_DIR is intentionally NOT set here: the feature is OFF by default, so the
# stock `docker run -v lib:/srv/videos:ro` behaves exactly as before.
VOLUME ["/srv/videos", "/data"]
EXPOSE 3000
USER node
CMD ["node", "build"]

# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
FROM ${NODE_IMAGE} AS release-build
WORKDIR /home/node/planner
RUN chown node:node .
USER node
COPY --chown=node package.json package-lock.json ./
RUN npm ci --no-audit
COPY --chown=node app.json tsconfig.json expo-env.d.ts ./
COPY --chown=node app/ ./app/
COPY --chown=node src/ ./src/
COPY --chown=node public/ ./public/
COPY --chown=node scripts/check-config.mjs scripts/check-release.mjs ./scripts/
ENV EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 EXPO_NO_TYPESCRIPT_SETUP=1
# Only the public values compiled into the browser app belong in these cache keys.
ARG EXPO_PUBLIC_SUPABASE_URL
ARG EXPO_PUBLIC_SUPABASE_ANON_KEY
RUN npm run build:production

FROM ${NODE_IMAGE} AS release-check
WORKDIR /verify
COPY --from=release-build /home/node/planner/dist/ ./dist/
COPY scripts/check-config.mjs scripts/check-release.mjs scripts/check-container.mjs ./scripts/
USER node
CMD ["node", "scripts/check-container.mjs"]

FROM nginx:stable-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce AS release
# Keep the pinned base while requiring the Alpine fixes until the next image refresh.
RUN apk --no-cache add --upgrade 'busybox>=1.37.0-r35' 'busybox-binsh>=1.37.0-r35' \
    'ssl_client>=1.37.0-r35' 'zlib>=1.4-r0'
COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY --from=release-build /home/node/planner/dist/ /srv/planner/
USER nginx
RUN nginx -t
EXPOSE 8080
HEALTHCHECK --interval=15s --start-period=5s --timeout=3s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/index.html || exit 1
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]

FROM ${NODE_IMAGE} AS development
ARG DEV_UID=1000
ARG DEV_GID=1000
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && test "$DEV_UID" -gt 0 && test "$DEV_GID" -gt 0 \
    && (getent group "$DEV_GID" >/dev/null || groupmod --gid "$DEV_GID" node) \
    && usermod --uid "$DEV_UID" --gid "$DEV_GID" node \
    && mkdir -p /workspace/node_modules /workspace/.expo \
    && chown -R "$DEV_UID:$DEV_GID" /workspace /home/node \
    && git config --system --add safe.directory /workspace
WORKDIR /workspace
COPY --chown=node package.json package-lock.json ./
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/planner-entrypoint
USER node
RUN npm ci && planner-entrypoint --record-dependencies
EXPOSE 8081
ENTRYPOINT ["planner-entrypoint"]
CMD ["npm", "run", "dev", "--", "--host", "lan"]

# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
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

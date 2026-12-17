# Tornyx weather dashboard: tiny Node image, no npm dependencies.
FROM node:22-alpine

ARG VORTEX_VERSION=dev
ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data \
    VORTEX_VERSION=${VORTEX_VERSION}

WORKDIR /app
COPY package.json ./
COPY server ./server
COPY scripts ./scripts
COPY web ./web
# The settings page (/admin/) shares the desktop app's settings styles and station list.
COPY desktop/settings.css desktop/settings-providers.js ./desktop/
# Static snapshot files are only for GitHub Pages; the server answers /api live.
# OpenSSH's sftp program, for sending NOAA reports to a web site over SFTP (NOAA_UPLOAD_URL=sftp://...).
RUN apk add --no-cache openssh-client-default && command -v sftp
RUN rm -rf web/api && mkdir -p /data && chown node:node /data

USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:${PORT}/healthz || exit 1

CMD ["node", "server/index.js"]

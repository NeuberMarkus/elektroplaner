# Elektroplaner – Docker-Image (Anleitung: README.md, Hetzner-Variante: ONLINE.md)

# 1) Oberfläche bauen – läuft immer auf der Plattform des Build-Rechners,
#    das Ergebnis (HTML/JS) ist für amd64 und arm64 identisch
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# 2) Laufzeit: nur Server + fertige Oberfläche
FROM node:24-alpine
LABEL org.opencontainers.image.title="Elektroplaner" \
      org.opencontainers.image.description="Elektroplanung direkt in PDF-Grundrissen"
WORKDIR /app
# PUBLIC=1 nur hinter einem HTTPS-Vorschaltserver setzen (sonst klappt die Anmeldung per http nicht)
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data PUBLIC=0 BACKUP_KEEP_DAYS=30
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server ./server
COPY --from=build /app/client/dist ./client/dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/version" >/dev/null || exit 1
CMD ["node", "server/server.js"]

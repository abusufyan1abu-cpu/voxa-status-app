FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends unzip python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY VOXA-Live-Deployment-Source.zip /tmp/source.zip
RUN unzip -q /tmp/source.zip -d /src
WORKDIR /src/SH-Connect/backend-server
RUN npm ci && npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=10000 MEDIA_STORAGE_DIR=/app/var/media BACKUP_DIR=/app/var/backups
WORKDIR /app
COPY --from=build /src/SH-Connect/backend-server/package.json ./
COPY --from=build /src/SH-Connect/backend-server/node_modules ./node_modules
COPY --from=build /src/SH-Connect/backend-server/dist ./dist
RUN mkdir -p /app/var/media /app/var/backups
EXPOSE 10000
CMD ["node", "dist/server.js"]

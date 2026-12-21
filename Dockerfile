FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /src
WORKDIR /src/SH-Connect/backend-server
COPY SH-Connect/backend-server/package.json SH-Connect/backend-server/package-lock.json ./
RUN npm ci
COPY SH-Connect/backend-server/tsconfig.json ./
COPY SH-Connect/backend-server/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=10000 MEDIA_STORAGE_DIR=/app/var/media BACKUP_DIR=/app/var/backups
ENV VOXA_DATABASE_SCHEMA_FILE=/app/database/schema.sql
WORKDIR /app
COPY SH-Connect/database/schema.sql /app/database/schema.sql
COPY SH-Connect/database/migrations /app/database/migrations
COPY --from=build /src/SH-Connect/backend-server/package.json ./
COPY --from=build /src/SH-Connect/backend-server/node_modules ./node_modules
COPY --from=build /src/SH-Connect/backend-server/dist ./dist
RUN mkdir -p /app/var/media /app/var/backups
EXPOSE 10000
CMD ["node", "dist/server.js"]

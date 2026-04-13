# Dockerfile — used for local testing with docker-compose.
# Railway uses Nixpacks (railway.toml) and does NOT need this file.

FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

FROM node:20-alpine AS runtime
RUN apk add --no-cache libstdc++ tini
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY src ./src
COPY package.json ./
RUN mkdir -p logs media
RUN addgroup -S appgroup && adduser -S appuser -G appgroup \
    && chown -R appuser:appgroup /app
USER appuser
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "src/index.js"]

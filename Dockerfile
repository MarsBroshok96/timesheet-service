# ---- Стадия 1: сборка ----
FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY prisma ./prisma
COPY src ./src
COPY tsconfig.json next.config.mjs ./
ENV DATABASE_URL="file:/tmp/build.db"

RUN npx prisma generate && npm run build

# ---- Стадия 2: рантайм ----
FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
# База — на томе (docker-compose.yml: db-data:/data).
ENV DATABASE_URL="file:/data/app.db"
ENV PORT=3000
EXPOSE 3000

# Прод-зависимости (next, antd, prisma, tsx — в dependencies).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && rm -rf ~/.npm

COPY --from=builder /app/.next ./.next
COPY --from=builder /app/prisma/schema.prisma ./prisma/schema.prisma
COPY --from=builder /app/prisma/migrations ./prisma/migrations
COPY --from=builder /app/prisma/calendar.ts ./prisma/calendar.ts
COPY --from=builder /app/prisma/seed.ts ./prisma/seed.ts

# Миграции — до старта сервера. Сид (npm run db:seed) запускается отдельно, не при старте.
CMD ["sh", "-c", "npx prisma migrate deploy && npm run start"]
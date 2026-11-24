# Stage 1: Dependencies
FROM node:22-alpine AS deps
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci

# Stage 2: Builder
FROM node:22-alpine AS builder
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1

RUN npx prisma generate
RUN npm run build

# Install isolated Prisma CLI for lightweight schema sync at container boot
RUN PRISMA_VER=$(node -p "require('./node_modules/prisma/package.json').version") && \
    npm install --prefix /opt/prisma "prisma@${PRISMA_VER}" --no-audit --no-fund && \
    npm cache clean --force

# Stage 3: Production Runner (Single-Container Full-Stack + SQLite WAL)
FROM node:22-alpine AS prod
RUN apk add --no-cache libc6-compat openssl sqlite wget
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

RUN mkdir -p /app/data /app/public

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /opt/prisma /opt/prisma

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["sh", "-c", "/opt/prisma/node_modules/.bin/prisma db push --skip-generate --schema=/app/prisma/schema.prisma && exec node server.js"]

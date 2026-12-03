# Stage 1: Build TypeScript & generate Prisma Client
FROM node:22-alpine AS builder

WORKDIR /app

RUN apk add --no-cache openssl

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json prisma.config.ts ./
COPY prisma ./prisma
COPY src ./src

RUN DATABASE_URL="postgresql://postgres:postgres@localhost:5432/payments_db" npx prisma generate
RUN npm run build

# Stage 2: Production dependencies
FROM node:22-alpine AS deps

WORKDIR /app

RUN apk add --no-cache openssl

COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./

RUN npm ci --omit=dev && \
    DATABASE_URL="postgresql://postgres:postgres@localhost:5432/payments_db" npx prisma generate && \
    npm cache clean --force

# Stage 3: Minimal non-root runtime
FROM node:22-alpine AS runner

WORKDIR /app

RUN apk add --no-cache openssl && \
    addgroup -S appgroup && \
    adduser -S appuser -G appgroup

ENV NODE_ENV=production

COPY --from=deps --chown=appuser:appgroup /app/node_modules ./node_modules
COPY --from=builder --chown=appuser:appgroup /app/dist ./dist
COPY --chown=appuser:appgroup package.json prisma.config.ts ./
COPY --chown=appuser:appgroup prisma ./prisma

USER appuser

EXPOSE 3333

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]

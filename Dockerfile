FROM node:20-bookworm-slim AS builder
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

# Install dependencies (copy prisma schema first so postinstall & generate can run)
COPY package.json package-lock.json* ./
COPY prisma ./prisma
RUN npm ci
COPY . .
# Generate Prisma client types before TypeScript compilation
RUN npx prisma generate
RUN npm run build

FROM node:20-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl postgresql-client \
    && rm -rf /var/lib/apt/lists/*

# Copy production files
COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/postgres/deploy-migrations ./postgres/deploy-migrations
COPY --from=builder /app/scripts ./scripts

EXPOSE 8000
CMD ["node", "dist/index.js"]

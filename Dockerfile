FROM node:20-alpine AS builder
WORKDIR /app

# Install dependencies (copy prisma schema first so postinstall & generate can run)
COPY package.json package-lock.json* ./
COPY prisma ./prisma
RUN npm ci
COPY . .
# Generate Prisma client types before TypeScript compilation
RUN npx prisma generate
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

# Copy production files
COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

EXPOSE 8000
CMD ["node", "dist/index.js"]

/**
 * Database client — Prisma edition.
 * Exposes initializeDatabase / getDatabase / closeDatabase shims so that
 * callers in index.ts don't need to change while still using the shared
 * Prisma client (lib/prisma.ts) as the single connection pool.
 */

import { prisma } from '../lib/prisma';
import type { PrismaClient } from '@prisma/client';

export { prisma };

/**
 * No-op: Prisma manages its own connection pool lazily on first query.
 * Returns the shared Prisma client for backward-compat.
 */
export function initializeDatabase(): PrismaClient {
  return prisma;
}

/**
 * Returns the shared Prisma client instance.
 */
export function getDatabase(): PrismaClient {
  return prisma;
}

/**
 * Gracefully disconnects the Prisma client.
 */
export async function closeDatabase(): Promise<void> {
  await prisma.$disconnect();
}

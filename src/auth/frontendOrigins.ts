const DEFAULT_ALLOWED_FRONTEND_ORIGINS = [
  'http://localhost:3000',
  'https://medipulse.life',
];

function normalizeOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

function splitOrigins(value: string | undefined): string[] {
  return (value || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => normalizeOrigin(origin) ?? origin);
}

export function getAllowedFrontendOrigins(): string[] {
  const configured = splitOrigins(process.env.ALLOWED_FRONTEND_ORIGINS);
  const legacyCorsOrigin = splitOrigins(process.env.CORS_ORIGIN);
  const frontendUrl = normalizeOrigin(process.env.FRONTEND_URL || '') ? [normalizeOrigin(process.env.FRONTEND_URL || '') as string] : [];

  const origins = configured.length > 0 ? configured : [...legacyCorsOrigin, ...DEFAULT_ALLOWED_FRONTEND_ORIGINS];

  return [...new Set([...origins, ...frontendUrl])];
}

export function isAllowedFrontendOrigin(origin: string): boolean {
  return getAllowedFrontendOrigins().includes(origin);
}

export function isLocalFrontendOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}
/**
 * PKCE (Proof Key for Public Clients) utilities for OAuth 2.0 / OIDC.
 * Implements RFC 7636 for enhanced security in public clients.
 */

import { randomBytes, createHash } from 'crypto';

/**
 * Generate a cryptographically secure random state parameter.
 * Used to prevent CSRF attacks and link authorization requests to callbacks.
 */
export function generateState(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Generate a PKCE code verifier.
 * RFC 7636 requires 43-128 characters from [A-Z] [a-z] [0-9] - . _ ~
 * We use 128 characters for maximum entropy.
 */
export function generateCodeVerifier(): string {
  const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  let verifier = '';
  const bytes = randomBytes(96); // 96 bytes provides ~128 valid characters
  for (let i = 0; i < 128; i++) {
    verifier += charset.charAt(bytes[i] % charset.length);
  }
  return verifier;
}

/**
 * Generate a PKCE code challenge from a code verifier.
 * Uses S256 method (SHA-256).
 */
export function generateCodeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

/**
 * Generate both verifier and challenge in one call.
 */
export function generatePKCEPair(): { verifier: string; challenge: string } {
  const verifier = generateCodeVerifier();
  const challenge = generateCodeChallenge(verifier);
  return { verifier, challenge };
}

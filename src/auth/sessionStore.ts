/**
 * Session store interface for storing authentication data server-side.
 * Can be swapped with Redis or other stores later without changing route code.
 */

export interface SessionData {
  sub: string; // OIDC subject
  role: string; // User role (patient, doctor, admin, etc.)
  roles: string[]; // All roles from the token
  app_user_id?: number; // Numeric Postgres users.id for the current app account
  preferred_username: string;
  name: string;
  given_name?: string;
  family_name?: string;
  email: string;
  access_token: string;
  refresh_token?: string;
  id_token: string;
  auth_subject_id?: number; // FK to auth_subjects table
  expires_at: number; // Timestamp when session expires
}

export interface PKCEData {
  state: string;
  code_verifier: string;
  return_to?: string;
}

export interface AuthExchangeUser {
  id: string;
  email: string;
  role: 'admin' | 'doctor' | 'patient' | 'h_admin' | 'unapproved';
  firstName?: string;
  lastName?: string;
}

export interface AuthExchangeData {
  token: string;
  user: AuthExchangeUser;
  redirectTo: string;
  expiresAt: number;
}

export interface SessionStore {
  // Session management
  setSession(sessionId: string, data: SessionData): Promise<void>;
  getSession(sessionId: string): Promise<SessionData | null>;
  deleteSession(sessionId: string): Promise<void>;

  // PKCE data storage
  setPKCEData(state: string, data: PKCEData): Promise<void>;
  getPKCEData(state: string): Promise<PKCEData | null>;
  deletePKCEData(state: string): Promise<void>;

  // One-time auth exchange codes for localhost callback handoff
  setAuthExchangeCode(code: string, data: AuthExchangeData): Promise<void>;
  consumeAuthExchangeCode(code: string): Promise<AuthExchangeData | null>;
}

/**
 * In-memory session store implementation.
 * Suitable for development or single-instance deployments.
 * For production with multiple instances, use Redis or similar.
 */
export class InMemorySessionStore implements SessionStore {
  private sessions = new Map<string, SessionData>();
  private pkceData = new Map<string, PKCEData>();
  private authExchangeCodes = new Map<string, AuthExchangeData>();
  private cleanupInterval: NodeJS.Timeout;

  constructor() {
    // Clean up expired sessions every 5 minutes
    this.cleanupInterval = setInterval(() => {
      this.cleanupExpiredSessions();
    }, 5 * 60 * 1000);
  }

  async setSession(sessionId: string, data: SessionData): Promise<void> {
    this.sessions.set(sessionId, data);
  }

  async getSession(sessionId: string): Promise<SessionData | null> {
    const session = this.sessions.get(sessionId);
    if (!session) return null;

    // Check if expired
    if (session.expires_at < Date.now()) {
      this.sessions.delete(sessionId);
      return null;
    }

    return session;
  }

  async deleteSession(sessionId: string): Promise<void> {
    this.sessions.delete(sessionId);
  }

  async setPKCEData(state: string, data: PKCEData): Promise<void> {
    this.pkceData.set(state, data);
  }

  async getPKCEData(state: string): Promise<PKCEData | null> {
    return this.pkceData.get(state) || null;
  }

  async deletePKCEData(state: string): Promise<void> {
    this.pkceData.delete(state);
  }

  async setAuthExchangeCode(code: string, data: AuthExchangeData): Promise<void> {
    this.authExchangeCodes.set(code, data);
  }

  async consumeAuthExchangeCode(code: string): Promise<AuthExchangeData | null> {
    const exchange = this.authExchangeCodes.get(code);
    if (!exchange) return null;

    this.authExchangeCodes.delete(code);

    if (exchange.expiresAt < Date.now()) {
      return null;
    }

    return exchange;
  }

  private cleanupExpiredSessions(): void {
    const now = Date.now();
    for (const [sessionId, session] of this.sessions) {
      if (session.expires_at < now) {
        this.sessions.delete(sessionId);
      }
    }

    for (const [code, exchange] of this.authExchangeCodes) {
      if (exchange.expiresAt < now) {
        this.authExchangeCodes.delete(code);
      }
    }
  }

  destroy(): void {
    clearInterval(this.cleanupInterval);
  }
}

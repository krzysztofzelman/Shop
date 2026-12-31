export type SessionStatus = 'unknown' | 'authenticated' | 'anonymous';

export interface Credentials {
  login: string;
  password: string;
}

export interface SessionResponse {
  login: string;
  expiresAt: string;
}

export type AgentUser = {
  id: string
  email: string
  name: string
  role: string
}

export type AuthSession = {
  user: AgentUser
  expiresAt: number
}

export type SignInErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'USER_NOT_CONFIRMED'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'MFA_REQUIRED'
  | 'TOO_MANY_ATTEMPTS'
  | 'CONFIGURATION'
  | 'UNKNOWN'

export class SignInError extends Error {
  constructor(
    public code: SignInErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'SignInError'
  }
}

export interface AuthAdapter {
  mode: 'cognito' | 'mock'
  signIn(username: string, password: string): Promise<AuthSession>
  signOut(): Promise<void>
  /** Restores a persisted session, refreshing tokens when possible. Returns null when none/expired. */
  restoreSession(): Promise<AuthSession | null>
  /** Short-lived bearer token for API Gateway (Cognito ID token). */
  getIdToken(): Promise<string | null>
}

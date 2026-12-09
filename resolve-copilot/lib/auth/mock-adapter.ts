import { MOCK_PASSWORD } from './config'
import { type AuthAdapter, type AuthSession, SignInError } from './types'

const STORAGE_KEY = 'resolve-copilot.mock-session'
const SESSION_TTL_MS = 30 * 60 * 1000

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function nameFromEmail(email: string) {
  const local = email.split('@')[0] ?? 'agent'
  return local
    .split(/[._-]/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join(' ')
}

/**
 * Local-development stand-in for Cognito. Only active when Cognito env vars
 * are missing. It grants no access to real resources.
 */
export const mockAuthAdapter: AuthAdapter = {
  mode: 'mock',

  async signIn(username, password) {
    await delay(700)
    const email = username.trim().toLowerCase()
    if (!email || password !== MOCK_PASSWORD) {
      throw new SignInError('INVALID_CREDENTIALS', 'Incorrect username or password.')
    }
    const session: AuthSession = {
      user: { id: `mock-${email}`, email, name: nameFromEmail(email) || 'Support Agent', role: 'Tier 2 Support' },
      expiresAt: Date.now() + SESSION_TTL_MS,
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session))
    return session
  },

  async signOut() {
    window.localStorage.removeItem(STORAGE_KEY)
  },

  async restoreSession() {
    await delay(250)
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    try {
      const session = JSON.parse(raw) as AuthSession
      if (session.expiresAt <= Date.now()) {
        window.localStorage.removeItem(STORAGE_KEY)
        return null
      }
      return session
    } catch {
      window.localStorage.removeItem(STORAGE_KEY)
      return null
    }
  },

  async getIdToken() {
    const session = await this.restoreSession()
    return session ? 'mock-id-token' : null
  },
}

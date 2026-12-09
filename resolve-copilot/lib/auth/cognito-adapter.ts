import type { CognitoUser, CognitoUserPool, CognitoUserSession } from 'amazon-cognito-identity-js'
import { cognitoConfig } from './config'
import { type AuthAdapter, type AuthSession, SignInError } from './types'

/**
 * Sign-in-only Cognito adapter (USER_SRP_AUTH). Uses a public app client —
 * no client secret or AWS credentials ever reach the browser.
 * Registration and password reset are intentionally not implemented.
 */
let poolPromise: Promise<CognitoUserPool> | null = null

function getPool() {
  poolPromise ??= import('amazon-cognito-identity-js').then(
    ({ CognitoUserPool }) =>
      new CognitoUserPool({ UserPoolId: cognitoConfig.userPoolId, ClientId: cognitoConfig.clientId }),
  )
  return poolPromise
}

function toSession(cognitoSession: CognitoUserSession): AuthSession {
  const payload = cognitoSession.getIdToken().decodePayload() as Record<string, string | undefined>
  const email = payload.email ?? payload['cognito:username'] ?? ''
  return {
    user: {
      id: payload.sub ?? email,
      email,
      name: payload.name ?? payload.given_name ?? email,
      role: payload['custom:role'] ?? 'Support Agent',
    },
    expiresAt: cognitoSession.getIdToken().getExpiration() * 1000,
  }
}

function getCurrentSession(user: CognitoUser) {
  return new Promise<CognitoUserSession | null>((resolve) => {
    user.getSession((error: Error | null, session: CognitoUserSession | null) => {
      resolve(error || !session?.isValid() ? null : session)
    })
  })
}

function mapError(error: { code?: string; name?: string; message?: string }): SignInError {
  const code = error.code ?? error.name
  switch (code) {
    case 'NotAuthorizedException':
      if (error.message?.toLowerCase().includes('attempts')) {
        return new SignInError('TOO_MANY_ATTEMPTS', 'Too many sign-in attempts. Wait a few minutes and try again.')
      }
      return new SignInError('INVALID_CREDENTIALS', 'Incorrect username or password.')
    case 'UserNotFoundException':
      return new SignInError('INVALID_CREDENTIALS', 'Incorrect username or password.')
    case 'UserNotConfirmedException':
      return new SignInError('USER_NOT_CONFIRMED', 'Your account is not active yet. Contact your administrator.')
    case 'TooManyRequestsException':
    case 'LimitExceededException':
      return new SignInError('TOO_MANY_ATTEMPTS', 'Too many sign-in attempts. Wait a few minutes and try again.')
    default:
      return new SignInError('UNKNOWN', 'Sign-in failed. Try again or contact your administrator.')
  }
}

export const cognitoAuthAdapter: AuthAdapter = {
  mode: 'cognito',

  async signIn(username, password) {
    const { AuthenticationDetails, CognitoUser } = await import('amazon-cognito-identity-js')
    const pool = await getPool()
    const user = new CognitoUser({ Username: username.trim(), Pool: pool })
    const details = new AuthenticationDetails({ Username: username.trim(), Password: password })

    return new Promise<AuthSession>((resolve, reject) => {
      user.authenticateUser(details, {
        onSuccess: (session) => resolve(toSession(session)),
        onFailure: (error) => reject(mapError(error)),
        newPasswordRequired: () =>
          reject(
            new SignInError(
              'PASSWORD_CHANGE_REQUIRED',
              'Your account requires a password update before first use. Contact your administrator.',
            ),
          ),
        mfaRequired: () =>
          reject(new SignInError('MFA_REQUIRED', 'Multi-factor sign-in is not supported in this console yet.')),
        totpRequired: () =>
          reject(new SignInError('MFA_REQUIRED', 'Multi-factor sign-in is not supported in this console yet.')),
      })
    })
  },

  async signOut() {
    const pool = await getPool()
    pool.getCurrentUser()?.signOut()
  },

  async restoreSession() {
    const pool = await getPool()
    const user = pool.getCurrentUser()
    if (!user) return null
    const session = await getCurrentSession(user)
    return session ? toSession(session) : null
  },

  async getIdToken() {
    const pool = await getPool()
    const user = pool.getCurrentUser()
    if (!user) return null
    const session = await getCurrentSession(user)
    return session?.getIdToken().getJwtToken() ?? null
  },
}

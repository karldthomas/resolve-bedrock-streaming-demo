import { cognitoAuthAdapter } from './cognito-adapter'
import { isCognitoConfigured } from './config'
import { mockAuthAdapter } from './mock-adapter'
import type { AuthAdapter } from './types'

export const authAdapter: AuthAdapter = isCognitoConfigured ? cognitoAuthAdapter : mockAuthAdapter

export * from './types'
export { isCognitoConfigured, MOCK_PASSWORD } from './config'

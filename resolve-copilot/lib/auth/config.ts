export const cognitoConfig = {
  userPoolId: process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID ?? '',
  clientId: process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID ?? '',
  region: process.env.NEXT_PUBLIC_COGNITO_REGION ?? '',
}

export const isCognitoConfigured = Boolean(cognitoConfig.userPoolId && cognitoConfig.clientId && cognitoConfig.region)

/** Credentials accepted by the local mock adapter. Never used when Cognito is configured. */
export const MOCK_PASSWORD = 'resolve-demo'

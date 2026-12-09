export type CopilotStreamRequest = {
  conversationId: string
  caseId: string
  question: string
}

export type CopilotStartEvent = { requestId: string }
export type CopilotResponseField = 'agentDecision' | 'agentRationale' | 'customerReply'
export type CopilotTokenEvent = { field?: CopilotResponseField; text: string }
export type CopilotDoneEvent = { complete: boolean; requestId: string }
export type CopilotErrorEvent = {
  code: string
  retryable: boolean
  complete: false
  requestId?: string
  message?: string
}

export type CopilotEvent =
  | { type: 'start'; data: CopilotStartEvent }
  | { type: 'token'; data: CopilotTokenEvent }
  | { type: 'done'; data: CopilotDoneEvent }
  | { type: 'error'; data: CopilotErrorEvent }

export type CopilotErrorKind =
  | 'retryable'
  | 'throttled'
  | 'validation'
  | 'network'
  | 'session'
  | 'permission'
  | 'config'
  | 'unknown'

export type CopilotFailure = {
  kind: CopilotErrorKind
  code: string
  status?: number
  retryable: boolean
  message: string
  requestId?: string
  retryAfterMs?: number
}

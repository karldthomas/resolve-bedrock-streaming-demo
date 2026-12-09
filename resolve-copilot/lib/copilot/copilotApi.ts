import { demoStore } from '@/lib/demo/demo-store'
import { mockCopilotFetch } from './mock-stream'
import { readSseStream } from './sse'
import type { CopilotEvent, CopilotFailure, CopilotStreamRequest } from './types'

/** Base URL of the API Gateway stage, e.g. https://abc123.execute-api.us-east-1.amazonaws.com/prod */
const API_BASE_URL = process.env.NEXT_PUBLIC_COPILOT_API_URL?.replace(/\/$/, '')

export class CopilotRequestError extends Error {
  constructor(public failure: CopilotFailure) {
    super(failure.message)
    this.name = 'CopilotRequestError'
  }
}

export function isMockStreaming() {
  return demoStore.get().mockStreaming || !API_BASE_URL
}

export function failureFromStatus(
  status: number,
  body: { code?: string; message?: string; requestId?: string } = {},
  retryAfterHeader?: string | null,
): CopilotFailure {
  const base = { status, requestId: body.requestId, code: body.code ?? `HTTP_${status}` }
  if (status === 400 || status === 422)
    return { ...base, kind: 'validation', retryable: false, message: body.message ?? 'The request was rejected as invalid.' }
  if (status === 401)
    return { ...base, kind: 'session', retryable: false, message: 'Your session has expired.' }
  if (status === 403)
    return { ...base, kind: 'permission', retryable: false, message: 'You do not have permission to use Copilot.' }
  if (status === 429) {
    const seconds = Number(retryAfterHeader)
    return {
      ...base,
      kind: 'throttled',
      retryable: true,
      message: 'Copilot is receiving too many requests.',
      retryAfterMs: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 3000,
    }
  }
  if (status >= 500)
    return { ...base, kind: 'retryable', retryable: true, message: 'Copilot is temporarily unavailable.' }
  return { ...base, kind: 'unknown', retryable: false, message: `Unexpected response (${status}).` }
}

export function failureFromErrorEvent(event: { code: string; retryable: boolean; requestId?: string; message?: string }): CopilotFailure {
  const kind =
    event.code === 'THROTTLED'
      ? 'throttled'
      : event.code === 'VALIDATION_ERROR'
        ? 'validation'
        : event.code === 'SESSION_EXPIRED'
          ? 'session'
          : event.code === 'ACCESS_DENIED'
            ? 'permission'
            : event.retryable
              ? 'retryable'
              : 'unknown'
  return {
    kind,
    code: event.code,
    retryable: event.retryable,
    requestId: event.requestId,
    message: event.message ?? 'The model stream ended with an error.',
    retryAfterMs: kind === 'throttled' ? 3000 : undefined,
  }
}

type StreamOptions = {
  signal: AbortSignal
  getAuthToken: () => Promise<string | null>
}

async function openStream(request: CopilotStreamRequest, { signal, getAuthToken }: StreamOptions) {
  if (isMockStreaming()) return mockCopilotFetch(request, signal)

  if (!API_BASE_URL) {
    throw new CopilotRequestError({
      kind: 'config',
      code: 'MISSING_API_URL',
      retryable: false,
      message: 'NEXT_PUBLIC_COPILOT_API_URL is not configured.',
    })
  }

  const token = await getAuthToken()
  if (!token) {
    throw new CopilotRequestError({ kind: 'session', code: 'NO_TOKEN', retryable: false, message: 'Your session has expired.' })
  }

  return fetch(`${API_BASE_URL}/copilot/stream`, {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(request),
  })
}

/**
 * Opens POST /copilot/stream and yields typed events.
 * Throws CopilotRequestError for non-2xx responses (before any tokens),
 * TypeError for network failures, and DOMException(AbortError) on cancel.
 */
export async function* streamCopilot(request: CopilotStreamRequest, options: StreamOptions): AsyncGenerator<CopilotEvent> {
  const response = await openStream(request, options)
  const headerRequestId = response.headers.get('x-request-id') ?? undefined

  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new CopilotRequestError(
      failureFromStatus(response.status, { requestId: headerRequestId, ...body }, response.headers.get('retry-after')),
    )
  }

  if (!response.body) {
    throw new CopilotRequestError({
      kind: 'unknown',
      code: 'EMPTY_BODY',
      retryable: true,
      requestId: headerRequestId,
      message: 'The server returned an empty stream.',
    })
  }

  for await (const message of readSseStream(response.body)) {
    let data: unknown
    try {
      data = JSON.parse(message.data)
    } catch {
      continue
    }
    if (message.event === 'start' || message.event === 'token' || message.event === 'done' || message.event === 'error') {
      yield { type: message.event, data } as CopilotEvent
    }
  }
}

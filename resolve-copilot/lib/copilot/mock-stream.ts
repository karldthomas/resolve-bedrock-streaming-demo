import { demoStore } from '@/lib/demo/demo-store'
import type { CopilotResponseField, CopilotStreamRequest } from './types'
import { encodeSse } from './sse'

const ERROR_CODE_FOR_STATUS: Record<number, { code: string; retryable: boolean }> = {
  400: { code: 'VALIDATION_ERROR', retryable: false },
  401: { code: 'SESSION_EXPIRED', retryable: false },
  403: { code: 'ACCESS_DENIED', retryable: false },
  429: { code: 'THROTTLED', retryable: true },
  500: { code: 'MODEL_STREAM_INTERRUPTED', retryable: true },
  503: { code: 'MODEL_UNAVAILABLE', retryable: true },
}

const MOCK_RESPONSE_FOR: Record<string, Record<CopilotResponseField, string>> = {
  'case-1842': {
    agentDecision: 'A refund is not supported for this two-day delay under the current shipping policy.',
    agentRationale: 'POL-SHIP-04 excludes refunds for delays under five business days unless paid expedited shipping was purchased.',
    customerReply:
      'I understand your concern about the delay. Your order is now expected to arrive on December 10. Because the delay is under five business days and the order used standard shipping, we cannot offer a refund for the delay.',
  },
  'case-1838': {
    agentDecision: 'Offer a prepaid return label and let the customer choose a replacement or refund.',
    agentRationale: 'POL-RET-05 treats shipping the wrong color as a fulfillment error.',
    customerReply:
      'I’m sorry you received the wrong color. We can provide a prepaid return label and arrange either the Moss sweater you ordered or a refund.',
  },
  'case-1831': {
    agentDecision: 'Direct the customer to the manufacturer warranty claim process.',
    agentRationale: 'The two-year warranty covers pump defects, while the standard return window is already closed.',
    customerReply:
      'The pump issue is covered by the manufacturer warranty through June 18, 2028. The next step is to start a claim through the manufacturer portal using order #1831 as proof of purchase.',
  },
  'case-1850': {
    agentDecision: 'Do not promise a refund yet; route the request to L2 because the paid shipping service cannot be verified.',
    agentRationale: 'POL-SHIP-07 permits a refund when paid expedited shipping missed its commitment, but the case record does not identify the purchased service level.',
    customerReply:
      'I’m sorry your projector missed its committed delivery date. I’m checking whether the expedited shipping charge qualifies for a refund. I need to verify the shipping service before I promise a refund, and I’ll follow up after that review.',
  },
}

const FALLBACK_RESPONSE: Record<CopilotResponseField, string> = {
  agentDecision: 'Review the case facts and applicable policy before responding.',
  agentRationale: 'The available case context does not contain enough detail for a more specific decision.',
  customerReply: 'I reviewed the case details and will follow up with the latest information available.',
}

function tokenize(text: string): string[] {
  return text.match(/\S+\s*|\s+/g) ?? []
}

function makeRequestId() {
  return `req-${Math.random().toString(36).slice(2, 8)}`
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('Aborted', 'AbortError'))
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(new DOMException('Aborted', 'AbortError'))
      },
      { once: true },
    )
  })
}

/**
 * Drop-in stand-in for `fetch(POST /copilot/stream)`. Returns a real `Response`
 * whose body is an SSE stream using the exact production event contract,
 * so the consuming code path is identical for mock and real backends.
 */
export async function mockCopilotFetch(request: CopilotStreamRequest, signal: AbortSignal): Promise<Response> {
  const cfg = demoStore.get()
  const requestId = makeRequestId()
  const shouldFail = demoStore.consumeFailure()
  const failBeforeFirstToken = shouldFail && cfg.failAfterChunks <= 0

  await wait(450 + Math.random() * 300, signal)

  if (!request.question.trim()) {
    return Response.json(
      { code: 'VALIDATION_ERROR', message: 'Question must not be empty.', requestId },
      { status: 400, headers: { 'x-request-id': requestId } },
    )
  }

  if (failBeforeFirstToken) {
    if (cfg.simulateDisconnect) throw new TypeError('Failed to fetch')
    const status = cfg.simulatedStatus === 'none' ? 500 : cfg.simulatedStatus
    const meta = ERROR_CODE_FOR_STATUS[status]
    const headers: Record<string, string> = { 'x-request-id': requestId }
    if (status === 429) headers['retry-after'] = '3'
    return Response.json(
      { code: meta.code, retryable: meta.retryable, message: `Simulated ${status} response.`, requestId },
      { status, headers },
    )
  }

  const response = MOCK_RESPONSE_FOR[request.caseId] ?? FALLBACK_RESPONSE
  const tokens = (Object.entries(response) as Array<[CopilotResponseField, string]>).flatMap(([field, text]) =>
    tokenize(text).map((token) => ({ field, text: token })),
  )
  const encoder = new TextEncoder()

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        controller.enqueue(encoder.encode(encodeSse('start', { requestId })))

        for (let i = 0; i < tokens.length; i++) {
          if (shouldFail && i === cfg.failAfterChunks) {
            if (cfg.simulateDisconnect) {
              controller.error(new TypeError('network error'))
              return
            }
            const status = cfg.simulatedStatus === 'none' ? 500 : cfg.simulatedStatus
            const meta = ERROR_CODE_FOR_STATUS[status]
            controller.enqueue(
              encoder.encode(
                encodeSse('error', { code: meta.code, retryable: meta.retryable, complete: false, requestId }),
              ),
            )
            controller.close()
            return
          }
          await wait(35 + Math.random() * 55, signal)
          controller.enqueue(encoder.encode(encodeSse('token', tokens[i])))
        }

        controller.enqueue(encoder.encode(encodeSse('done', { complete: true, requestId })))
        controller.close()
      } catch (error) {
        controller.error(error)
      }
    },
  })

  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream', 'x-request-id': requestId },
  })
}

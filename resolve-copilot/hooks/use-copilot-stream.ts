'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { CopilotRequestError, failureFromErrorEvent, streamCopilot } from '@/lib/copilot/copilotApi'
import { parseCopilotResponse, type CopilotResponse } from '@/lib/copilot/response'
import type { CopilotFailure } from '@/lib/copilot/types'

export type StreamPhase =
  | 'idle'
  | 'connecting'
  | 'streaming'
  | 'retrying'
  | 'complete'
  | 'interrupted'
  | 'failed'

export type CopilotStreamState = {
  phase: StreamPhase
  /** Text received so far. Only final when phase === 'complete'. */
  draft: string
  /** Structured fields received from the streaming response. */
  response: CopilotResponse
  requestId: string | null
  failure: CopilotFailure | null
  /** 1-based attempt within the current generation (auto-retries increment it). */
  attempt: number
  maxAttempts: number
  retryInMs: number | null
  /** True when an incomplete draft from a previous generation was thrown away. */
  discardedPartial: boolean
  question: string
}

type Options = {
  caseId: string
  conversationId: string
  getAuthToken: () => Promise<string | null>
  onSessionExpired: () => void
}

const MAX_ATTEMPTS = 3
const BACKOFF_MS = [1200, 2400]

const INITIAL: CopilotStreamState = {
  phase: 'idle',
  draft: '',
  response: { agentDecision: '', agentRationale: '', customerReply: '' },
  requestId: null,
  failure: null,
  attempt: 1,
  maxAttempts: MAX_ATTEMPTS,
  retryInMs: null,
  discardedPartial: false,
  question: '',
}

function isAbort(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError'
}

export function useCopilotStream(options: Options) {
  const [state, setState] = useState<CopilotStreamState>(INITIAL)
  const optionsRef = useRef(options)
  const abortRef = useRef<AbortController | null>(null)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const runIdRef = useRef(0)
  const stateRef = useRef(state)

  useEffect(() => {
    optionsRef.current = options
  })
  useEffect(() => {
    stateRef.current = state
  }, [state])

  const clearPending = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
    retryTimerRef.current = null
  }, [])

  useEffect(() => clearPending, [clearPending])

  const run = useCallback(
    async (question: string, attempt: number, discardedPartial: boolean) => {
      clearPending()
      const controller = new AbortController()
      abortRef.current = controller
      const runId = ++runIdRef.current
      const isCurrent = () => runIdRef.current === runId

      setState({
        ...INITIAL,
        phase: attempt > 1 ? 'retrying' : 'connecting',
        attempt,
        question,
        discardedPartial,
      })

      let receivedToken = false
      let receivedStructuredToken = false
      let requestId: string | null = null

      const failBeforeTokens = (failure: CopilotFailure) => {
        const id = failure.requestId ?? requestId
        if (failure.kind === 'session') optionsRef.current.onSessionExpired()

        if (failure.retryable && failure.kind !== 'session' && attempt < MAX_ATTEMPTS) {
          const delay = failure.retryAfterMs ?? BACKOFF_MS[attempt - 1] ?? 3000
          setState((s) => ({ ...s, phase: 'retrying', failure, requestId: id, retryInMs: delay }))
          retryTimerRef.current = setTimeout(() => {
            if (isCurrent()) void run(question, attempt + 1, discardedPartial)
          }, delay)
          return
        }
        setState((s) => ({ ...s, phase: 'failed', failure, requestId: id, retryInMs: null }))
      }

      const interrupt = (failure: CopilotFailure) => {
        if (failure.kind === 'session') optionsRef.current.onSessionExpired()
        setState((s) => ({ ...s, phase: 'interrupted', failure, requestId: failure.requestId ?? requestId }))
      }

      try {
        const events = streamCopilot(
          { caseId: optionsRef.current.caseId, conversationId: optionsRef.current.conversationId, question },
          { signal: controller.signal, getAuthToken: optionsRef.current.getAuthToken },
        )

        for await (const event of events) {
          if (!isCurrent()) return

          if (event.type === 'start') {
            requestId = event.data.requestId
            setState((s) => ({ ...s, requestId, failure: null, retryInMs: null }))
          } else if (event.type === 'token') {
            receivedToken = true
            if (event.data.field) receivedStructuredToken = true
            setState((s) => {
              const response = event.data.field
                ? {
                    ...s.response,
                    [event.data.field]: `${s.response[event.data.field]}${event.data.text}`,
                  }
                : s.response
              return { ...s, phase: 'streaming', draft: s.draft + event.data.text, response }
            })
          } else if (event.type === 'done') {
            if (event.data.complete) {
              setState((s) => ({
                ...s,
                phase: 'complete',
                response: receivedStructuredToken ? s.response : parseCopilotResponse(s.draft),
                requestId: event.data.requestId ?? requestId,
              }))
            } else {
              interrupt({
                kind: 'retryable',
                code: 'INCOMPLETE_RESPONSE',
                retryable: true,
                requestId: event.data.requestId,
                message: 'The model reported an incomplete response.',
              })
            }
            return
          } else if (event.type === 'error') {
            const failure = failureFromErrorEvent({ ...event.data, requestId: event.data.requestId ?? requestId ?? undefined })
            if (receivedToken) interrupt(failure)
            else failBeforeTokens(failure)
            return
          }
        }

        if (!isCurrent()) return
        const failure: CopilotFailure = {
          kind: 'retryable',
          code: 'STREAM_ENDED_UNEXPECTEDLY',
          retryable: true,
          requestId: requestId ?? undefined,
          message: 'The stream closed before completion.',
        }
        if (receivedToken) interrupt(failure)
        else failBeforeTokens(failure)
      } catch (error) {
        if (isAbort(error) || !isCurrent()) return
        const failure: CopilotFailure =
          error instanceof CopilotRequestError
            ? error.failure
            : {
                kind: 'network',
                code: 'NETWORK_ERROR',
                retryable: true,
                requestId: requestId ?? undefined,
                message: 'The network connection was lost.',
              }
        if (receivedToken) interrupt(failure)
        else failBeforeTokens(failure)
      }
    },
    [clearPending],
  )

  const generate = useCallback(
    (question: string) => {
      const prev = stateRef.current
      const discarded = (prev.phase === 'interrupted' || prev.phase === 'streaming') && prev.draft.length > 0
      void run(question, 1, discarded)
    },
    [run],
  )

  const regenerate = useCallback(() => {
    generate(stateRef.current.question)
  }, [generate])

  const cancel = useCallback(() => {
    clearPending()
    runIdRef.current++
    setState((s) =>
      s.draft
        ? {
            ...s,
            phase: 'interrupted',
            retryInMs: null,
            failure: {
              kind: 'retryable',
              code: 'CANCELLED_BY_AGENT',
              retryable: true,
              requestId: s.requestId ?? undefined,
              message: 'Generation was stopped.',
            },
          }
        : { ...INITIAL, question: s.question },
    )
  }, [clearPending])

  const reset = useCallback(() => {
    clearPending()
    runIdRef.current++
    setState(INITIAL)
  }, [clearPending])

  const isBusy = state.phase === 'connecting' || state.phase === 'streaming' || state.phase === 'retrying'
  const isComplete = state.phase === 'complete'

  return { state, generate, regenerate, cancel, reset, isBusy, isComplete }
}

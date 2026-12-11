'use client'

import { AlertTriangle, Check, Copy, Loader2, PencilLine, RotateCw, Send, Sparkles, Square } from 'lucide-react'
import { type ChangeEvent, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useCopilotStream, type CopilotStreamState } from '@/hooks/use-copilot-stream'
import { casesApi } from '@/lib/cases-api'
import type { SupportCase } from '@/lib/types'
import { cn } from '@/lib/utils'

type Props = {
  data: SupportCase
  onInsert: (reply: string) => void
  onReviewStarted: () => void
}

export function CopilotPanel({ data, onInsert, onReviewStarted }: Props) {
  const { getIdToken, markSessionExpired } = useAuth()
  const [question, setQuestion] = useState(data.suggestedQuestion)
  const [editedReply, setEditedReply] = useState<string | null>(null)
  const [reviewState, setReviewState] = useState<'idle' | 'starting' | 'started' | 'failed'>('idle')
  const reviewAttemptRef = useRef<string | null>(null)
  const { state, generate, regenerate, cancel, isBusy, isComplete } = useCopilotStream({
    caseId: data.id,
    conversationId: data.conversationId,
    getAuthToken: getIdToken,
    onSessionExpired: markSessionExpired,
  })

  const response = state.response
  const customerReply = editedReply ?? response.customerReply
  const canGenerate = question.trim().length > 0 && !isBusy
  const isAmbiguousCase = data.reviewScenario === 'ambiguous_shipping_refund'
  const reviewDecisionRecorded = data.review?.status === 'approved' || data.review?.status === 'rejected'
  const workflowStillStarting = (reviewState === 'starting' || reviewState === 'started') && !reviewDecisionRecorded
  const reviewPending = data.review?.status === 'pending' || workflowStillStarting
  const reviewRejected = data.review?.status === 'rejected'
  const sendBlocked = reviewPending || reviewRejected

  useEffect(() => {
    if (!isComplete || !isAmbiguousCase || data.review?.status === 'pending') return
    const attemptKey = state.requestId ?? `${state.question}:${response.agentDecision}:${response.customerReply}`
    if (reviewAttemptRef.current === attemptKey) return
    reviewAttemptRef.current = attemptKey
    setReviewState('starting')
    void casesApi
      .startReview(data.id, { question: state.question, response })
      .then((review) => {
        if (!review) {
          setReviewState('started')
          toast.success('L2 review workflow started')
          onReviewStarted()
          return
        }
        setReviewState('started')
        toast.success('L2 review requested; the reviewer has been notified')
        onReviewStarted()
      })
      .catch(() => {
        setReviewState('failed')
        toast.error('The L2 review workflow could not be started. Try again.')
      })
  }, [data.id, data.review?.status, isAmbiguousCase, isComplete, onReviewStarted, response, state.question, state.requestId])

  function handleGenerate() {
    if (!canGenerate) return
    setEditedReply(null)
    generate(question.trim())
  }

  function handleRegenerate() {
    setEditedReply(null)
    regenerate()
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    e.preventDefault()
    handleGenerate()
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(customerReply).catch(() => null)
    toast.success('Reply copied')
  }

  function handleInsert() {
    if (sendBlocked) return
    onInsert(customerReply)
    toast.success('Reply sent to customer')
  }

  return (
    <section aria-labelledby="copilot-heading" className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-xs">
      <div className="flex items-center justify-between gap-3">
        <h2 id="copilot-heading" className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="size-4 text-primary" aria-hidden="true" />
          Copilot
        </h2>
        <PhaseIndicator state={state} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="copilot-question">Ask about this case</Label>
        <Textarea
          id="copilot-question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={2}
          maxLength={1000}
          className="resize-none leading-relaxed"
          disabled={isBusy}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Ctrl/Cmd + Enter to generate</span>
          {isBusy ? (
            <Button variant="outline" size="sm" onClick={cancel}>
              <Square aria-hidden="true" />
              Stop
            </Button>
          ) : (
            <Button size="sm" onClick={handleGenerate} disabled={!canGenerate}>
              <Sparkles aria-hidden="true" />
              {state.phase === 'idle' ? 'Generate reply' : 'Generate new reply'}
            </Button>
          )}
        </div>
      </div>

      {state.discardedPartial && isBusy && (
        <p className="text-xs text-muted-foreground">The previous incomplete draft was discarded.</p>
      )}

      {isAmbiguousCase && !data.review && reviewState === 'idle' && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-soft p-3 text-sm text-warning-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>This case is intentionally ambiguous. A completed draft will be sent to L2 for review before it can be sent.</span>
        </div>
      )}

      {reviewPending && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-soft p-3 text-sm text-warning-foreground">
          <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden="true" />
          <span>The draft is awaiting L2 review. The reviewer has been notified and customer-facing actions are locked.</span>
        </div>
      )}

      {reviewRejected && data.review?.decisionNote && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span><strong>L2 requested changes:</strong> {data.review.decisionNote} Regenerate the draft before sending.</span>
        </div>
      )}

      {state.phase === 'retrying' && state.failure && (
        <div role="status" className="flex items-start gap-2 rounded-lg bg-secondary p-3 text-sm">
          <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden="true" />
          <span>
            {state.failure.message} Retrying (attempt {Math.min(state.attempt + 1, state.maxAttempts)} of {state.maxAttempts})…
          </span>
        </div>
      )}

      {state.phase === 'failed' && state.failure && (
        <FailureNotice state={state} onRetry={handleRegenerate} />
      )}

      {(state.draft || state.phase === 'connecting' || state.phase === 'streaming') && state.phase !== 'failed' && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold">Copilot response</p>
            {isComplete && (
              <span className="flex items-center gap-1 text-xs font-medium text-accent-foreground">
                <Check className="size-3" aria-hidden="true" />
                Complete response
              </span>
            )}
          </div>

          <ResponseField
            id="copilot-agent-decision"
            label="Agent decision"
            value={response?.agentDecision ?? ''}
            placeholder={isBusy ? 'Generating the agent decision…' : 'No agent decision returned.'}
            readOnly
            ariaLive={isBusy}
          />
          <ResponseField
            id="copilot-agent-rationale"
            label="Agent rationale"
            value={response?.agentRationale ?? ''}
            placeholder={isBusy ? 'Generating the policy-based rationale…' : 'No agent rationale returned.'}
            readOnly
            ariaLive={isBusy}
          />
          <ResponseField
            id="copilot-customer-reply"
            label="Customer reply"
            value={customerReply}
            placeholder={isBusy ? 'Generating the customer-facing reply…' : 'No customer reply returned.'}
            readOnly={!isComplete || editedReply === null}
            onChange={(event) => setEditedReply(event.target.value)}
            rows={8}
            ariaLive={isBusy}
            className={cn(isComplete && 'border-primary/30 bg-success-soft/40', state.phase === 'interrupted' && 'border-warning/50')}
          />
        </div>
      )}

      {state.phase === 'interrupted' && state.failure && (
        <div role="alert" className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning-soft p-3 text-sm text-warning-foreground">
          <p className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              {state.failure.code === 'CANCELLED_BY_AGENT'
                ? 'Generation stopped before the draft was complete.'
                : 'The draft was interrupted before it was complete.'}{' '}
              This partial text is not a final answer and can&apos;t be sent. Regenerating discards it and starts a new draft.
            </span>
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <RequestId id={state.requestId} />
            <Button size="sm" variant="outline" onClick={handleRegenerate} className="bg-card">
              <RotateCw aria-hidden="true" />
              Regenerate
            </Button>
          </div>
        </div>
      )}

      {(state.draft || isComplete) && state.phase !== 'failed' && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <RequestId id={state.requestId} />
          <div className="flex flex-wrap gap-2">
            {isComplete && (
              <Button size="sm" variant="ghost" onClick={handleRegenerate}>
                <RotateCw aria-hidden="true" />
                Regenerate
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={handleCopy} disabled={!isComplete || !customerReply.trim()}>
              <Copy aria-hidden="true" />
              Copy reply
            </Button>
            <Button size="sm" variant="outline" onClick={() => setEditedReply(customerReply)} disabled={!isComplete || editedReply !== null}>
              <PencilLine aria-hidden="true" />
              Edit reply
            </Button>
            <Button size="sm" onClick={handleInsert} disabled={!isComplete || !customerReply.trim() || sendBlocked}>
              <Send aria-hidden="true" />
              Send to customer
            </Button>
          </div>
          {!isComplete && (
            <p className="w-full text-xs text-muted-foreground">Actions unlock once the draft is complete.</p>
          )}
          {isComplete && sendBlocked && (
            <p className="w-full text-xs text-warning-foreground">Customer actions unlock after L2 approves this recommendation.</p>
          )}
        </div>
      )}
    </section>
  )
}

type ResponseFieldProps = {
  id: string
  label: string
  value: string
  placeholder: string
  readOnly: boolean
  rows?: number
  ariaLive?: boolean
  className?: string
  onChange?: (event: ChangeEvent<HTMLTextAreaElement>) => void
}

function ResponseField({
  id,
  label,
  value,
  placeholder,
  readOnly,
  rows = 3,
  ariaLive = false,
  className,
  onChange,
}: ResponseFieldProps) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        value={value}
        placeholder={placeholder}
        readOnly={readOnly}
        onChange={onChange}
        rows={rows}
        aria-live={ariaLive ? 'polite' : undefined}
        aria-busy={ariaLive || undefined}
        className={cn('leading-relaxed', className)}
      />
    </div>
  )
}

function PhaseIndicator({ state }: { state: CopilotStreamState }) {
  const map: Record<CopilotStreamState['phase'], { label: string; className: string } | null> = {
    idle: null,
    connecting: { label: 'Connecting', className: 'bg-secondary text-secondary-foreground' },
    streaming: { label: 'Writing', className: 'bg-success-soft text-accent-foreground' },
    retrying: { label: 'Retrying', className: 'bg-warning-soft text-warning-foreground' },
    complete: { label: 'Complete', className: 'bg-success-soft text-accent-foreground' },
    interrupted: { label: 'Incomplete', className: 'bg-warning-soft text-warning-foreground' },
    failed: { label: 'Failed', className: 'bg-destructive/10 text-destructive' },
  }
  const meta = map[state.phase]
  return (
    <span role="status" aria-live="polite" className="text-xs">
      {meta && (
        <span className={cn('flex items-center gap-1.5 rounded-full px-2 py-0.5 font-medium', meta.className)}>
          {state.phase === 'complete' ? (
            <Check className="size-3" aria-hidden="true" />
          ) : (
            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
          )}
          {meta.label}
        </span>
      )}
    </span>
  )
}

const FAILURE_TITLE: Record<string, string> = {
  throttled: 'Copilot is busy right now.',
  validation: 'The request was rejected.',
  network: 'Connection lost.',
  session: 'Your session expired.',
  permission: "You don't have access to Copilot for this case.",
  config: 'Copilot is not configured.',
  retryable: 'Copilot is temporarily unavailable.',
  unknown: 'Something went wrong.',
}

function FailureNotice({ state, onRetry }: { state: CopilotStreamState; onRetry: () => void }) {
  const failure = state.failure!
  const showRetry = failure.kind !== 'session' && failure.kind !== 'permission' && failure.kind !== 'config'
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
        <div className="flex flex-col gap-1">
          <p className="font-medium">{FAILURE_TITLE[failure.kind] ?? FAILURE_TITLE.unknown}</p>
          <p className="text-muted-foreground">
            {failure.message}
            {state.attempt > 1 && ` Tried ${state.attempt} times.`}
          </p>
          {!failure.retryable && showRetry && (
            <p className="text-muted-foreground">
              The request could not be completed and won&apos;t be retried automatically. Edit the question above and try again.
            </p>
          )}
          {state.discardedPartial && <p className="text-muted-foreground">The previous incomplete draft was discarded.</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <RequestId id={failure.requestId ?? state.requestId} code={failure.code} />
        {showRetry && (
          <Button size="sm" variant="outline" onClick={onRetry} className="bg-card">
            <RotateCw aria-hidden="true" />
            Try again
          </Button>
        )}
      </div>
    </div>
  )
}

function RequestId({ id, code }: { id: string | null | undefined; code?: string }) {
  if (!id && !code) return <span />
  return (
    <span className="font-mono text-xs text-muted-foreground">
      {code && <span>{code}</span>}
      {code && id && ' · '}
      {id && <span>req {id}</span>}
    </span>
  )
}

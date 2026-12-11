'use client'

import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, XCircle } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { useSWRConfig } from 'swr'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { casesApi } from '@/lib/cases-api'
import { formatDateTime } from '@/lib/format'
import type { ReviewDecision, ReviewTaskSummary } from '@/lib/types'
import { cn } from '@/lib/utils'

export function ReviewQueue({ tasks, onRefresh }: { tasks: ReviewTaskSummary[] | undefined; onRefresh: () => void }) {
  if (!tasks?.length) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
        <span className="grid size-11 place-items-center rounded-full bg-success-soft text-accent-foreground">
          <CheckCircle2 className="size-5" aria-hidden="true" />
        </span>
        <p className="font-medium">No pending L2 reviews</p>
        <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
          New review tasks will appear here after the confidence assessor finds an ambiguous or high-risk recommendation.
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {tasks.map((task) => (
        <ReviewTaskCard key={task.id} task={task} onRefresh={onRefresh} />
      ))}
    </div>
  )
}

function ReviewTaskCard({ task, onRefresh }: { task: ReviewTaskSummary; onRefresh: () => void }) {
  const { mutate: globalMutate } = useSWRConfig()
  const [note, setNote] = useState('')
  const [decision, setDecision] = useState<ReviewDecision | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleDecision(nextDecision: ReviewDecision) {
    setSubmitting(true)
    const result = await casesApi.decideReview(task.id, nextDecision, note).catch(() => null)
    setSubmitting(false)
    if (!result) {
      toast.error('Could not save the L2 decision. Try again.')
      return
    }
    setDecision(nextDecision)
    await Promise.all([
      globalMutate('reviews:pending'),
      globalMutate(['case', task.caseId]),
      globalMutate('cases:active'),
    ])
    onRefresh()
    toast.success(nextDecision === 'approved' ? 'Review approved' : 'Changes requested from the case agent')
  }

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-warning/40 bg-card p-4 shadow-xs">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-foreground">L2 review</span>
            <span className="font-mono text-xs text-muted-foreground">{task.caseId}</span>
          </div>
          <h2 className="font-semibold">{task.subject}</h2>
          <p className="text-sm text-muted-foreground">
            {task.customerName} · Order {task.orderNumber} · Requested {formatDateTime(task.requestedAt)}
          </p>
        </div>
        <Link
          href={`/cases/${task.caseId}`}
          className="flex items-center gap-1.5 self-start rounded-md text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Open case
          <ExternalLink className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
        <div className="flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <span className="font-medium">Confidence {Math.round(task.confidence * 100)}%</span>
            <span>{task.summary}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 rounded-lg bg-secondary p-3 text-xs text-muted-foreground">
          {task.reasonCodes.map((reason) => (
            <span key={reason} className="rounded-full border border-border px-2 py-1 font-mono">
              {reason}
            </span>
          ))}
        </div>
      </div>

      {task.response?.agentDecision && (
        <div className="flex flex-col gap-1 rounded-lg border border-border p-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">AI recommendation</span>
          <p className="text-sm leading-relaxed">{task.response.agentDecision}</p>
          {task.response.agentRationale && <p className="text-sm leading-relaxed text-muted-foreground">{task.response.agentRationale}</p>}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <label htmlFor={`review-note-${task.id}`} className="text-sm font-medium">
          L2 decision note
        </label>
        <Textarea
          id={`review-note-${task.id}`}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={3}
          placeholder="Explain why you approved or rejected this recommendation. The case agent will see this note."
          disabled={submitting || decision !== null}
        />
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        {decision ? (
          <span className={cn('flex items-center gap-2 text-sm font-medium', decision === 'approved' ? 'text-accent-foreground' : 'text-destructive')}>
            {decision === 'approved' ? <CheckCircle2 className="size-4" aria-hidden="true" /> : <XCircle className="size-4" aria-hidden="true" />}
            {decision === 'approved' ? 'Approved' : 'Changes requested'}
          </span>
        ) : (
          <>
            <Button variant="outline" onClick={() => handleDecision('rejected')} disabled={submitting}>
              {submitting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <XCircle aria-hidden="true" />}
              Request changes
            </Button>
            <Button onClick={() => handleDecision('approved')} disabled={submitting}>
              {submitting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
              Approve
            </Button>
          </>
        )}
      </div>
    </article>
  )
}

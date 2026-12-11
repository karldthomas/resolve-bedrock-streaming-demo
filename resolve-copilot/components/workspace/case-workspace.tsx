'use client'

import { AlertTriangle, ArrowLeft, ArrowUpRight, CheckCircle2, RotateCw } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { useSWRConfig } from 'swr'
import { PriorityLabel, ReviewBadge, StatusBadge } from '@/components/cases/status-badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/components/auth/auth-context'
import { useCase } from '@/hooks/use-cases'
import { casesApi } from '@/lib/cases-api'
import { formatDateTime } from '@/lib/format'
import type { Message } from '@/lib/types'
import { CaseContext, CaseTimeline, PolicySources } from './case-context'
import { ConversationThread } from './conversation-thread'
import { CopilotPanel } from './copilot-panel'

export function CaseWorkspace({ caseId }: { caseId: string }) {
  const { data, error, isLoading, mutate } = useCase(caseId)
  const { user } = useAuth()
  const { mutate: globalMutate } = useSWRConfig()
  const [sent, setSent] = useState<Message[]>([])
  const [updating, setUpdating] = useState(false)

  if (isLoading) return <WorkspaceSkeleton />

  if (error) {
    return (
      <div role="alert" className="m-4 flex flex-col items-start gap-3 rounded-xl border border-border bg-card p-6 lg:m-8">
        <p className="font-medium">This case could not be loaded.</p>
        <Button variant="outline" size="sm" onClick={() => mutate()}>
          <RotateCw aria-hidden="true" />
          Try again
        </Button>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="m-4 flex flex-col items-start gap-3 rounded-xl border border-border bg-card p-6 lg:m-8">
        <p className="font-medium">Case not found</p>
        <p className="text-sm text-muted-foreground">
          No case with ID <span className="font-mono">{caseId}</span> is assigned to you.
        </p>
        <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/cases" />}>
          Back to active cases
        </Button>
      </div>
    )
  }

  const resolved = data.status === 'resolved'
  const escalated = data.status === 'escalated'
  const reviewPending = data.review?.status === 'pending'

  async function handleStatus(status: 'resolved' | 'escalated') {
    setUpdating(true)
    const updated = await casesApi.updateStatus(caseId, status).catch(() => null)
    setUpdating(false)
    if (!updated) {
      toast.error(`Could not ${status === 'resolved' ? 'resolve' : 'escalate'} the case. Try again.`)
      return
    }
    await mutate(updated, { revalidate: false })
    void globalMutate((key) => typeof key === 'string' && key.startsWith('cases'))
    toast.success(status === 'resolved' ? `Case ${caseId} resolved` : `Case ${caseId} escalated to Tier 2`)
  }

  function handleInsert(body: string) {
    setSent((prev) => [
      ...prev,
      { id: `sent-${Date.now()}`, author: 'agent', name: user?.name ?? 'Agent', body, sentAt: new Date().toISOString() },
    ])
  }

  return (
    <div className="flex flex-1 flex-col">
      <header className="flex flex-col gap-3 border-b border-border bg-card px-4 py-4 lg:px-8">
        <Link
          href="/cases"
          className="flex items-center gap-1.5 self-start rounded text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Active cases
        </Link>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-xl font-semibold tracking-tight text-balance">{data.subject}</h1>
              <StatusBadge status={data.status} />
              {data.review && <ReviewBadge status={data.review.status} />}
            </div>
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="font-mono text-xs">{data.id}</span>
              <span aria-hidden="true">·</span>
              <span>{data.customer.name}</span>
              <span aria-hidden="true">·</span>
              <span>Order {data.order.number}</span>
              <span aria-hidden="true">·</span>
              <span>Opened {formatDateTime(data.openedAt)}</span>
              <span aria-hidden="true">·</span>
              <PriorityLabel priority={data.priority} />
            </p>
          </div>
          <div className="flex flex-wrap gap-2 self-start sm:self-auto">
            <Button
              variant="outline"
              onClick={() => handleStatus('escalated')}
              disabled={resolved || escalated || reviewPending || updating}
              className="border-warning/50 text-warning-foreground hover:bg-warning-soft"
            >
              <ArrowUpRight aria-hidden="true" />
              {escalated ? 'Escalated' : 'Escalate'}
            </Button>
            <Button variant="outline" onClick={() => handleStatus('resolved')} disabled={resolved || reviewPending || updating}>
              <CheckCircle2 aria-hidden="true" />
              {resolved ? 'Resolved' : 'Mark resolved'}
            </Button>
          </div>
        </div>
      </header>

      {reviewPending && (
        <div className="flex items-start gap-3 border-b border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning-foreground lg:px-8">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <p className="font-semibold">This case is awaiting L2 review.</p>
            <p>{data.review?.summary ?? 'The confidence workflow is still creating the L2 task.'} The L2 reviewer has been notified, and the customer reply remains locked until a decision is recorded.</p>
          </div>
        </div>
      )}

      {data.review && data.review.status !== 'pending' && (
        <div className={`flex items-start gap-3 border-b px-4 py-3 text-sm lg:px-8 ${data.review.status === 'approved' ? 'border-primary/20 bg-success-soft text-accent-foreground' : 'border-destructive/20 bg-destructive/5 text-destructive'}`}>
          {data.review.status === 'approved' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
          <div className="flex flex-col gap-1">
            <p className="font-semibold">{data.review.status === 'approved' ? 'L2 approved this recommendation.' : 'L2 requested changes to this recommendation.'}</p>
            {data.review.decisionNote && <p>{data.review.decisionNote}</p>}
            {data.review.reviewer && <p className="text-xs opacity-80">Reviewed by {data.review.reviewer}{data.review.reviewedAt ? ` · ${formatDateTime(data.review.reviewedAt)}` : ''}</p>}
          </div>
        </div>
      )}

      <div className="grid flex-1 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6 p-4 lg:p-8">
          <ConversationThread messages={[...data.messages, ...sent]} />
          {!resolved && <CopilotPanel key={data.id} data={data} onInsert={handleInsert} onReviewStarted={() => void mutate()} />}
          <section aria-labelledby="timeline-heading" className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4">
            <h2 id="timeline-heading" className="text-sm font-semibold">
              Case timeline
            </h2>
            <CaseTimeline data={data} />
          </section>
        </div>
        <aside
          aria-label="Case context"
          className="border-t border-border bg-card xl:sticky xl:top-0 xl:h-dvh xl:overflow-y-auto xl:border-l xl:border-t-0"
        >
          <CaseContext data={data} />
          <PolicySources data={data} />
        </aside>
      </div>
    </div>
  )
}

function WorkspaceSkeleton() {
  return (
    <div className="flex flex-col gap-6 p-4 lg:p-8" aria-busy="true" aria-label="Loading case">
      <Skeleton className="h-8 w-80" />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-20 w-3/4" />
          <Skeleton className="h-48 w-full" />
        </div>
        <Skeleton className="h-96 w-full" />
      </div>
    </div>
  )
}

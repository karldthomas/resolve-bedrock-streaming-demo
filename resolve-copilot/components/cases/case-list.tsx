'use client'

import { ChevronRight, Inbox, RotateCw } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDateTime } from '@/lib/format'
import type { CaseSummary } from '@/lib/types'
import { PriorityLabel, ReviewBadge, StatusBadge } from './status-badge'

type Props = {
  cases: CaseSummary[] | undefined
  isLoading: boolean
  error: unknown
  onRetry: () => void
  emptyTitle: string
  emptyDescription: string
  linkable?: boolean
}

export function CaseList({ cases, isLoading, error, onRetry, emptyTitle, emptyDescription, linkable = true }: Props) {
  if (isLoading) {
    return (
      <ul className="flex flex-col gap-3" aria-busy="true" aria-label="Loading cases">
        {[0, 1, 2].map((i) => (
          <li key={i}>
            <Skeleton className="h-20 w-full rounded-xl" />
          </li>
        ))}
      </ul>
    )
  }

  if (error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-border bg-card p-6">
        <p className="font-medium">Cases could not be loaded.</p>
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCw aria-hidden="true" />
          Try again
        </Button>
      </div>
    )
  }

  if (!cases?.length) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
        <span className="grid size-11 place-items-center rounded-full bg-secondary text-muted-foreground">
          <Inbox className="size-5" aria-hidden="true" />
        </span>
        <p className="font-medium">{emptyTitle}</p>
        <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">{emptyDescription}</p>
        <Button size="sm" className="mt-2" nativeButton={false} render={<Link href="/cases/new" />}>
          Open a case
        </Button>
      </div>
    )
  }

  return (
    <ul className="flex flex-col gap-3">
      {cases.map((c) => {
        const content = (
          <>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{c.customerName}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {c.id} · Order {c.orderNumber}
                </span>
              </div>
              <p className="truncate text-sm text-muted-foreground">{c.subject}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <StatusBadge status={c.status} />
              {c.review && <ReviewBadge status={c.review.status} />}
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <PriorityLabel priority={c.priority} />
                <span aria-hidden="true">·</span>
                <time dateTime={c.openedAt}>{formatDateTime(c.openedAt)}</time>
              </span>
            </div>
            {linkable && <ChevronRight className="hidden size-4 text-muted-foreground sm:block" aria-hidden="true" />}
          </>
        )
        const className =
          'flex items-center gap-4 rounded-xl border border-border bg-card p-4 shadow-xs transition-colors'
        return (
          <li key={c.id}>
            {linkable ? (
              <Link
                href={`/cases/${c.id}`}
                className={`${className} hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
              >
                {content}
              </Link>
            ) : (
              <div className={className}>{content}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

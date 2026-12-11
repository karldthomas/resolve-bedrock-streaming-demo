'use client'

import { ClipboardCheck, RotateCw } from 'lucide-react'
import { ReviewQueue } from '@/components/reviews/review-queue'
import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useReviewTasks } from '@/hooks/use-cases'

export default function ReviewsPage() {
  const { data, error, isLoading, mutate } = useReviewTasks()

  return (
    <>
      <PageHeader
        title="L2 reviews"
        description="Review ambiguous or high-risk AI recommendations before the case agent replies to the customer."
        actions={
          <Button variant="outline" size="sm" onClick={() => mutate()} disabled={isLoading}>
            <RotateCw className={isLoading ? 'animate-spin' : undefined} aria-hidden="true" />
            Refresh
          </Button>
        }
      />
      <div className="mx-auto w-full max-w-4xl p-4 lg:p-8">
        {isLoading ? (
          <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading L2 reviews">
            {[0, 1].map((item) => <Skeleton key={item} className="h-72 w-full rounded-xl" />)}
          </div>
        ) : error ? (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-border bg-card p-6">
            <p className="font-medium">L2 reviews could not be loaded.</p>
            <Button variant="outline" size="sm" onClick={() => mutate()}>
              <RotateCw aria-hidden="true" />
              Try again
            </Button>
          </div>
        ) : (
          <>
            {data?.length ? (
              <div className="mb-5 flex items-center gap-2 text-sm text-muted-foreground">
                <ClipboardCheck className="size-4" aria-hidden="true" />
                {data.length} pending review{data.length === 1 ? '' : 's'} · updates automatically
              </div>
            ) : null}
            <ReviewQueue tasks={data} onRefresh={() => void mutate()} />
          </>
        )}
      </div>
    </>
  )
}

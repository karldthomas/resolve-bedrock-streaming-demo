'use client'

import { CaseList } from '@/components/cases/case-list'
import { PageHeader } from '@/components/shell/page-header'
import { useCaseHistory } from '@/hooks/use-cases'

export default function HistoryPage() {
  const { data, error, isLoading, mutate } = useCaseHistory()
  return (
    <>
      <PageHeader title="History" description="Recently resolved cases. Read-only." />
      <div className="mx-auto w-full max-w-4xl p-4 lg:p-8">
        <CaseList
          cases={data}
          isLoading={isLoading}
          error={error}
          onRetry={() => mutate()}
          linkable={false}
          emptyTitle="No resolved cases yet"
          emptyDescription="Cases you resolve will appear here."
        />
      </div>
    </>
  )
}

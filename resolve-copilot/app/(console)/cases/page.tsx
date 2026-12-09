'use client'

import { Plus } from 'lucide-react'
import Link from 'next/link'
import { CaseList } from '@/components/cases/case-list'
import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { useActiveCases } from '@/hooks/use-cases'

export default function ActiveCasesPage() {
  const { data, error, isLoading, mutate } = useActiveCases()
  return (
    <>
      <PageHeader
        title="Active cases"
        description="Cases assigned to you that still need a response."
        actions={
          <Button nativeButton={false} render={<Link href="/cases/new" />}>
            <Plus aria-hidden="true" />
            New case
          </Button>
        }
      />
      <div className="mx-auto w-full max-w-4xl p-4 lg:p-8">
        <CaseList
          cases={data}
          isLoading={isLoading}
          error={error}
          onRetry={() => mutate()}
          emptyTitle="No active cases"
          emptyDescription="You're all caught up. Open a case from an order number to start drafting a reply."
        />
      </div>
    </>
  )
}

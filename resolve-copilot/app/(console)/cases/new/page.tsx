import type { Metadata } from 'next'
import { NewCaseForm } from '@/components/cases/new-case-form'
import { PageHeader } from '@/components/shell/page-header'

export const metadata: Metadata = { title: 'New case' }

export default function NewCasePage() {
  return (
    <>
      <PageHeader title="New case" description="Look up an order to open its case workspace." />
      <div className="mx-auto w-full max-w-xl p-4 lg:p-8">
        <NewCaseForm />
      </div>
    </>
  )
}

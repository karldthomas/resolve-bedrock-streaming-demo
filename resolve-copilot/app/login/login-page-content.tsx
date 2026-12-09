'use client'

import { useSearchParams } from 'next/navigation'
import { LoginForm } from '@/components/auth/login-form'
import { Brand } from '@/components/shell/brand'

export function LoginPageContent() {
  const searchParams = useSearchParams()
  const reason = searchParams.get('reason')
  const next = searchParams.get('next') ?? ''
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/cases'

  return (
    <main className="flex min-h-dvh flex-col lg:flex-row">
      <section className="flex flex-col justify-between gap-10 bg-sidebar p-8 text-sidebar-foreground lg:w-[44%] lg:p-12">
        <Brand />
        <div className="flex max-w-md flex-col gap-4">
          <h1 className="text-pretty text-3xl font-semibold tracking-tight lg:text-4xl">
            Answer with the full picture of every order.
          </h1>
          <p className="leading-relaxed text-sidebar-muted">
            Resolve Copilot pulls order, delivery, and policy context into one workspace and drafts a reply you
            review before anything reaches the customer.
          </p>
        </div>
        <p className="text-xs text-sidebar-muted">Internal tool · Access is provisioned by your administrator.</p>
      </section>

      <section className="flex flex-1 items-center justify-center p-6 lg:p-12">
        <LoginForm expired={reason === 'expired'} next={safeNext} />
      </section>
    </main>
  )
}

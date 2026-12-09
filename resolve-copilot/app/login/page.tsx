import type { Metadata } from 'next'
import { Suspense } from 'react'
import { LoginPageContent } from './login-page-content'

export const metadata: Metadata = { title: 'Sign in' }

export default function LoginPage() {
  return (
    <Suspense fallback={<LoginPageFallback />}>
      <LoginPageContent />
    </Suspense>
  )
}

function LoginPageFallback() {
  return (
    <main className="flex min-h-dvh flex-col lg:flex-row">
      <section className="flex flex-col justify-between gap-10 bg-sidebar p-8 text-sidebar-foreground lg:w-[44%] lg:p-12" />
      <section className="flex flex-1 items-center justify-center p-6 lg:p-12">
        <div className="h-56 w-full max-w-sm animate-pulse rounded-md bg-muted" aria-busy="true" aria-label="Loading sign-in" />
      </section>
    </main>
  )
}

'use client'

import { useAuth } from '@/components/auth/auth-context'
import { PageHeader } from '@/components/shell/page-header'
import { isCognitoConfigured } from '@/lib/auth/config'
import { useDemoConfig } from '@/lib/demo/demo-store'

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border py-3 text-sm last:border-b-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  )
}

export default function SettingsPage() {
  const { user } = useAuth()
  const demo = useDemoConfig()
  const apiUrl = process.env.NEXT_PUBLIC_COPILOT_API_URL
  return (
    <>
      <PageHeader title="Settings" description="Your account and environment details. Accounts are managed by your administrator." />
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4 lg:p-8">
        <section aria-labelledby="account-h" className="rounded-xl border border-border bg-card px-5 py-2">
          <h2 id="account-h" className="py-3 text-sm font-semibold">
            Account
          </h2>
          <dl>
            <Row label="Name" value={user?.name} />
            <Row label="Email" value={user?.email} />
            <Row label="Role" value={user?.role || '—'} />
          </dl>
        </section>
        <section aria-labelledby="env-h" className="rounded-xl border border-border bg-card px-5 py-2">
          <h2 id="env-h" className="py-3 text-sm font-semibold">
            Environment
          </h2>
          <dl>
            <Row label="Authentication" value={isCognitoConfigured ? 'Amazon Cognito' : 'Mock (local development)'} />
            <Row label="Copilot streaming" value={demo.mockStreaming ? 'Mock SSE stream' : 'POST /copilot/stream'} />
            <Row label="API base URL" value={<span className="font-mono text-xs">{apiUrl || 'Not configured'}</span>} />
          </dl>
        </section>
      </div>
    </>
  )
}

'use client'

import { AlertTriangle, RotateCw } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'

export default function ConsoleError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="m-4 flex max-w-xl flex-col gap-4 rounded-xl border border-border bg-card p-6 lg:m-8">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
        <div className="flex flex-col gap-1">
          <h1 className="font-semibold">This view hit an unexpected error</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            The rest of the console is still available. You can retry or return to your active cases.
          </p>
          {error.digest && <p className="font-mono text-xs text-muted-foreground">ref {error.digest}</p>}
        </div>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={reset}>
          <RotateCw aria-hidden="true" />
          Try again
        </Button>
        <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/cases" />}>
          Active cases
        </Button>
      </div>
    </div>
  )
}

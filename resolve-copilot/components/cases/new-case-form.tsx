'use client'

import { Loader2, Search } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { casesApi } from '@/lib/cases-api'

export function NewCaseForm() {
  const router = useRouter()
  const [orderNumber, setOrderNumber] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!/^#?\d{3,10}$/.test(orderNumber.trim())) {
      setError('Enter a numeric order number, for example #1842.')
      return
    }
    setPending(true)
    setError(null)
    const found = await casesApi.findByOrderNumber(orderNumber).catch(() => null)
    if (!found) {
      setError(`No order matches ${orderNumber.trim()}. Check the number and try again.`)
      setPending(false)
      return
    }
    router.push(`/cases/${found.id}`)
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4 rounded-xl border border-border bg-card p-6 shadow-xs" noValidate>
      <div className="flex flex-col gap-2">
        <Label htmlFor="order-number">Order number</Label>
        <Input
          id="order-number"
          inputMode="numeric"
          placeholder="#1842"
          value={orderNumber}
          onChange={(e) => setOrderNumber(e.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'order-error' : 'order-hint'}
          className="h-10 font-mono"
          autoFocus
        />
        {error ? (
          <p id="order-error" role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : (
          <p id="order-hint" className="text-sm text-muted-foreground">
            Sample orders: #1842, #1838, #1831
          </p>
        )}
      </div>
      <Button type="submit" className="h-10 self-start" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Search aria-hidden="true" />}
        {pending ? 'Looking up…' : 'Open case'}
      </Button>
    </form>
  )
}

'use client'

import { AlertCircle, Clock, FlaskConical, Loader2, LogIn } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { SignInError } from '@/lib/auth/types'
import { useAuth } from './auth-context'

export function LoginForm({ expired, next }: { expired: boolean; next: string }) {
  const { status, mode, signIn } = useAuth()
  const router = useRouter()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (status === 'authenticated') router.replace(next)
  }, [status, next, router])

  if (status === 'loading' || status === 'authenticated') {
    return (
      <div className="flex w-full max-w-sm flex-col gap-4" aria-busy="true" aria-label="Checking session">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-64" />
        <Skeleton className="mt-4 h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    )
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!username.trim() || !password) {
      setError('Enter your username or email and password.')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await signIn(username, password)
    } catch (err) {
      setError(err instanceof SignInError ? err.message : 'Sign-in failed. Try again.')
      setSubmitting(false)
    }
  }

  return (
    <div className="flex w-full max-w-sm flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">Use the agent account your administrator created.</p>
      </div>

      {expired && !error && (
        <Alert>
          <Clock aria-hidden="true" />
          <AlertTitle>Your session expired</AlertTitle>
          <AlertDescription>For security, sign in again to continue working on your cases.</AlertDescription>
        </Alert>
      )}

      {mode === 'mock' && (
        <Alert className="border-warning/40 bg-warning-soft text-warning-foreground">
          <FlaskConical aria-hidden="true" />
          <AlertTitle>Design mockup</AlertTitle>
          <AlertDescription className="text-warning-foreground">
            <p>Local mock mode is active. Use any email and the password <code>resolve-demo</code>.</p>
          </AlertDescription>
        </Alert>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-2">
          <Label htmlFor="username">Username or email</Label>
          <Input
            id="username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={submitting}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'login-error' : undefined}
            className="h-10"
            autoFocus
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'login-error' : undefined}
            className="h-10"
          />
        </div>

        {error && (
          <p id="login-error" role="alert" className="flex items-start gap-2 text-sm text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}

        <Button type="submit" size="lg" className="h-10" disabled={submitting}>
          {submitting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <LogIn aria-hidden="true" />}
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Need access or locked out? Contact your support operations administrator.
      </p>
    </div>
  )
}

'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { authAdapter } from '@/lib/auth'
import type { AgentUser, AuthSession } from '@/lib/auth/types'

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'expired'

type AuthContextValue = {
  status: AuthStatus
  user: AgentUser | null
  mode: 'cognito' | 'mock'
  signIn: (username: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  markSessionExpired: () => void
  getIdToken: () => Promise<string | null>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [session, setSession] = useState<AuthSession | null>(null)

  useEffect(() => {
    let active = true
    void authAdapter
      .restoreSession()
      .then((restored) => {
        if (!active) return
        setSession(restored)
        setStatus(restored ? 'authenticated' : 'unauthenticated')
      })
      .catch(() => {
        if (!active) return
        setSession(null)
        setStatus('unauthenticated')
      })
    return () => {
      active = false
    }
  }, [])

  const signIn = useCallback(async (username: string, password: string) => {
    const next = await authAdapter.signIn(username, password)
    setSession(next)
    setStatus('authenticated')
  }, [])

  const signOut = useCallback(async () => {
    await authAdapter.signOut()
    setSession(null)
    setStatus('unauthenticated')
  }, [])

  const markSessionExpired = useCallback(() => {
    void authAdapter.signOut()
    setSession(null)
    setStatus('expired')
  }, [])

  const getIdToken = useCallback(() => authAdapter.getIdToken(), [])

  useEffect(() => {
    if (!session || status !== 'authenticated') return
    const remaining = Math.max(0, session.expiresAt - Date.now())
    const timer = window.setTimeout(markSessionExpired, remaining)
    return () => window.clearTimeout(timer)
  }, [markSessionExpired, session, status])

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user: session?.user ?? null,
      mode: authAdapter.mode,
      signIn,
      signOut,
      markSessionExpired,
      getIdToken,
    }),
    [getIdToken, markSessionExpired, session, signIn, signOut, status],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}

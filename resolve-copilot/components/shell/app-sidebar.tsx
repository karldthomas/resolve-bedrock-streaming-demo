'use client'

import { ClipboardCheck, History, Inbox, LogOut, Plus, Settings } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { Button } from '@/components/ui/button'
import { useActiveCases, useReviewTasks } from '@/hooks/use-cases'
import { cn } from '@/lib/utils'
import { Brand } from './brand'

const NAV = [
  { href: '/cases', label: 'Active cases', icon: Inbox, match: (p: string) => p === '/cases' || /^\/cases\/case-/.test(p) },
  { href: '/reviews', label: 'L2 reviews', icon: ClipboardCheck, match: (p: string) => p.startsWith('/reviews') },
  { href: '/history', label: 'History', icon: History, match: (p: string) => p.startsWith('/history') },
  { href: '/settings', label: 'Settings', icon: Settings, match: (p: string) => p.startsWith('/settings') },
]

export function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname()
  const { user, mode, signOut } = useAuth()
  const { data: activeCases } = useActiveCases()
  const { data: reviewTasks } = useReviewTasks()

  async function handleSignOut() {
    await signOut()
    toast.success('Signed out')
  }

  const initials = (user?.name ?? 'A')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  return (
    <div className="flex h-full flex-col gap-6 bg-sidebar p-4 text-sidebar-foreground">
      <Link
        href="/cases"
        onClick={onNavigate}
        className="rounded-md px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
      >
        <Brand />
      </Link>

      <Button
        nativeButton={false}
        render={<Link href="/cases/new" onClick={onNavigate} />}
        className="h-9 justify-start bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90 focus-visible:ring-sidebar-ring"
      >
        <Plus aria-hidden="true" />
        New case
      </Button>

      <nav aria-label="Primary" className="flex flex-col gap-1">
        {NAV.map((item) => {
          const active = item.match(pathname)
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex h-9 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                active
                  ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                  : 'text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
              )}
            >
              <item.icon className="size-4" aria-hidden="true" />
              <span className="flex-1">{item.label}</span>
              {item.href === '/cases' && <ActiveCount count={activeCases?.length} />}
              {item.href === '/reviews' && <ActiveCount count={reviewTasks?.length} />}
            </Link>
          )
        })}
      </nav>

      <div className="mt-auto flex flex-col gap-3 border-t border-sidebar-border pt-4">
        {mode === 'mock' && (
          <p className="rounded-md bg-sidebar-accent px-2.5 py-1.5 text-xs text-sidebar-muted">
            Mockup — sign-in not connected
          </p>
        )}
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-full bg-sidebar-accent text-xs font-semibold"
          >
            {initials}
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium">{user?.name}</span>
            <span className="truncate text-xs text-sidebar-muted">{user?.email}</span>
          </div>
        </div>
        <Button
          variant="ghost"
          onClick={handleSignOut}
          className="h-9 justify-start text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-sidebar-ring"
        >
          <LogOut aria-hidden="true" />
          Sign out
        </Button>
      </div>
    </div>
  )
}

function ActiveCount({ count }: { count: number | undefined }) {
  if (count === undefined) return null
  return (
    <span className="rounded-full bg-sidebar-border px-2 py-0.5 font-mono text-xs text-sidebar-foreground">
      <span className="sr-only">, </span>
      {count}
      <span className="sr-only"> open</span>
    </span>
  )
}

import { Badge } from '@/components/ui/badge'
import type { CaseStatus } from '@/lib/types'
import { cn } from '@/lib/utils'

const STATUS: Record<CaseStatus, { label: string; className: string }> = {
  open: { label: 'Open', className: 'border-primary/30 bg-success-soft text-accent-foreground' },
  pending: { label: 'Pending', className: 'border-border bg-secondary text-secondary-foreground' },
  awaiting_customer: { label: 'Awaiting customer', className: 'border-border bg-secondary text-secondary-foreground' },
  escalated: { label: 'Escalated', className: 'border-warning/40 bg-warning-soft text-warning-foreground' },
  resolved: { label: 'Resolved', className: 'border-border bg-muted text-muted-foreground' },
}

export function StatusBadge({ status, className }: { status: CaseStatus; className?: string }) {
  const meta = STATUS[status]
  return (
    <Badge variant="outline" className={cn('gap-1.5 font-medium', meta.className, className)}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {meta.label}
    </Badge>
  )
}

export function PriorityLabel({ priority }: { priority: 'low' | 'normal' | 'high' }) {
  if (priority !== 'high') return <span className="text-xs capitalize text-muted-foreground">{priority}</span>
  return <span className="text-xs font-medium text-warning-foreground">High priority</span>
}

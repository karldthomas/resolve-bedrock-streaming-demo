import { Badge } from '@/components/ui/badge'
import type { CaseStatus, ReviewStatus } from '@/lib/types'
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

export function ReviewBadge({ status }: { status: ReviewStatus }) {
  const meta =
    status === 'pending'
      ? { label: 'Awaiting L2', className: 'border-warning/40 bg-warning-soft text-warning-foreground' }
      : status === 'approved'
        ? { label: 'L2 approved', className: 'border-primary/30 bg-success-soft text-accent-foreground' }
        : { label: 'L2 changes requested', className: 'border-destructive/30 bg-destructive/5 text-destructive' }
  return (
    <Badge variant="outline" className={cn('gap-1.5 font-medium', meta.className)}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {meta.label}
    </Badge>
  )
}

import { cn } from '@/lib/utils'

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative grid size-8 shrink-0 place-items-center rounded-lg bg-sidebar-primary font-mono text-sm font-semibold text-sidebar-primary-foreground',
        className,
      )}
    >
      R
      <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full border-2 border-sidebar bg-warning" />
    </span>
  )
}

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <BrandMark />
      <span className="flex flex-col leading-tight">
        <span className="text-sm font-semibold tracking-tight">Resolve Copilot</span>
        <span className="text-xs text-sidebar-muted">Agent assist</span>
      </span>
    </span>
  )
}

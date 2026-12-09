import { BookOpen, Package, RotateCcw, ShieldCheck, Truck, UserRound } from 'lucide-react'
import { formatDate, formatDateTime } from '@/lib/format'
import type { SupportCase } from '@/lib/types'
import { cn } from '@/lib/utils'

function Section({ icon: Icon, title, children }: { icon: typeof Package; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-b border-border p-4 last:border-b-0" aria-label={title}>
      <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <Icon className="size-4" aria-hidden="true" />
        {title}
      </h2>
      {children}
    </section>
  )
}

function Row({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn('text-right', mono && 'font-mono text-xs')}>{value}</dd>
    </div>
  )
}

const DELIVERY_LABEL: Record<SupportCase['delivery']['status'], string> = {
  in_transit: 'In transit',
  delayed: 'Delayed',
  delivered: 'Delivered',
  exception: 'Exception',
}

export function CaseContext({ data }: { data: SupportCase }) {
  const { customer, order, delivery, returns, warranty } = data
  const deliveryAttention = delivery.status === 'delayed' || delivery.status === 'exception'

  return (
    <div className="flex flex-col">
      <Section icon={UserRound} title="Customer">
        <dl className="flex flex-col gap-2">
          <Row label="Name" value={customer.name} />
          <Row label="Email" value={<span className="break-all">{customer.email}</span>} />
          <Row label="Tier" value={customer.tier} />
          <Row label="Lifetime orders" value={customer.lifetimeOrders} />
        </dl>
      </Section>

      <Section icon={Package} title={`Order ${order.number}`}>
        <dl className="flex flex-col gap-2">
          <Row label="Placed" value={formatDateTime(order.placedAt)} />
          <Row label="Total" value={order.total} />
          <Row label="Payment" value={order.paymentMethod} />
        </dl>
        <ul className="flex flex-col gap-2 rounded-lg bg-secondary p-3">
          {order.items.map((item) => (
            <li key={item.sku} className="flex items-start justify-between gap-3 text-sm">
              <span className="flex flex-col">
                <span>{item.name}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {item.sku} × {item.qty}
                </span>
              </span>
              <span>{item.price}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section icon={Truck} title="Delivery">
        <p
          className={cn(
            'self-start rounded-md px-2 py-1 text-xs font-medium',
            deliveryAttention ? 'bg-warning-soft text-warning-foreground' : 'bg-success-soft text-accent-foreground',
          )}
        >
          {DELIVERY_LABEL[delivery.status]}
          {delivery.delayDays > 0 && ` · ${delivery.delayDays} day${delivery.delayDays === 1 ? '' : 's'} late`}
        </p>
        <dl className="flex flex-col gap-2">
          <Row label="Carrier" value={delivery.carrier} />
          <Row label="Tracking" value={delivery.trackingNumber} mono />
          <Row label="Original ETA" value={formatDate(delivery.originalEta)} />
          <Row label="Updated ETA" value={formatDate(delivery.updatedEta)} />
        </dl>
      </Section>

      <Section icon={RotateCcw} title="Returns">
        <dl className="flex flex-col gap-2">
          <Row label="Eligible" value={returns.eligible ? 'Yes' : 'No'} />
          <Row label="Window ends" value={formatDate(returns.windowEndsAt)} />
        </dl>
        <p className="text-sm leading-relaxed text-muted-foreground">{returns.note}</p>
      </Section>

      <Section icon={ShieldCheck} title="Warranty">
        <dl className="flex flex-col gap-2">
          <Row label="Coverage" value={warranty.coverage} />
          <Row label="Expires" value={formatDate(warranty.expiresAt)} />
        </dl>
        <p className="text-sm leading-relaxed text-muted-foreground">{warranty.note}</p>
      </Section>
    </div>
  )
}

export function PolicySources({ data }: { data: SupportCase }) {
  return (
    <Section icon={BookOpen} title="Policy sources">
      <ul className="flex flex-col gap-3">
        {data.policies.map((p) => (
          <li key={p.id} className="flex flex-col gap-1 rounded-lg border border-border p-3">
            <span className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-medium">{p.title}</span>
              <span className="font-mono text-xs text-muted-foreground">{p.section}</span>
            </span>
            <p className="text-sm leading-relaxed text-muted-foreground">{p.excerpt}</p>
          </li>
        ))}
      </ul>
    </Section>
  )
}

export function CaseTimeline({ data }: { data: SupportCase }) {
  return (
    <ol className="flex flex-col gap-4">
      {data.timeline.map((e) => (
        <li key={e.id} className="flex gap-3">
          <span
            aria-hidden="true"
            className={cn(
              'mt-1.5 size-2 shrink-0 rounded-full',
              e.tone === 'attention' ? 'bg-warning' : e.tone === 'positive' ? 'bg-primary' : 'bg-border',
            )}
          />
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">{e.label}</span>
            {e.detail && <span className="text-sm text-muted-foreground">{e.detail}</span>}
            <time dateTime={e.at} className="text-xs text-muted-foreground">
              {formatDateTime(e.at)}
            </time>
          </div>
        </li>
      ))}
    </ol>
  )
}

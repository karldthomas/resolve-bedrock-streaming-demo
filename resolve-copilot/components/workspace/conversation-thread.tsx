import { formatDateTime } from '@/lib/format'
import type { Message } from '@/lib/types'
import { cn } from '@/lib/utils'

export function ConversationThread({ messages }: { messages: Message[] }) {
  return (
    <ol className="flex flex-col gap-4" aria-label="Conversation">
      {messages.map((m) => {
        if (m.author === 'system') {
          return (
            <li key={m.id} className="text-center text-xs text-muted-foreground">
              {m.body} · <time dateTime={m.sentAt}>{formatDateTime(m.sentAt)}</time>
            </li>
          )
        }
        const isAgent = m.author === 'agent'
        return (
          <li key={m.id} className={cn('flex flex-col gap-1', isAgent ? 'items-end' : 'items-start')}>
            <span className="flex items-baseline gap-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{m.name}</span>
              <time dateTime={m.sentAt}>{formatDateTime(m.sentAt)}</time>
            </span>
            <p
              className={cn(
                'max-w-prose whitespace-pre-wrap rounded-xl px-4 py-3 text-sm leading-relaxed',
                isAgent ? 'bg-primary text-primary-foreground' : 'border border-border bg-card',
              )}
            >
              {m.body}
            </p>
          </li>
        )
      })}
    </ol>
  )
}

export type CaseStatus = 'open' | 'pending' | 'awaiting_customer' | 'escalated' | 'resolved'

export type Message = {
  id: string
  author: 'customer' | 'agent' | 'system'
  name: string
  body: string
  sentAt: string
}

export type TimelineEvent = {
  id: string
  label: string
  detail?: string
  at: string
  tone: 'neutral' | 'positive' | 'attention'
}

export type PolicySource = {
  id: string
  title: string
  excerpt: string
  section: string
}

export type SupportCase = {
  id: string
  conversationId: string
  status: CaseStatus
  priority: 'low' | 'normal' | 'high'
  subject: string
  openedAt: string
  customer: {
    name: string
    email: string
    tier: string
    lifetimeOrders: number
  }
  order: {
    number: string
    placedAt: string
    total: string
    paymentMethod: string
    items: { name: string; sku: string; qty: number; price: string }[]
  }
  delivery: {
    carrier: string
    trackingNumber: string
    status: 'in_transit' | 'delayed' | 'delivered' | 'exception'
    originalEta: string
    updatedEta: string
    delayDays: number
  }
  returns: {
    eligible: boolean
    windowEndsAt: string
    note: string
  }
  warranty: {
    coverage: string
    expiresAt: string
    note: string
  }
  policies: PolicySource[]
  timeline: TimelineEvent[]
  messages: Message[]
  suggestedQuestion: string
}

export type CaseSummary = Pick<SupportCase, 'id' | 'status' | 'priority' | 'subject' | 'openedAt'> & {
  customerName: string
  orderNumber: string
}

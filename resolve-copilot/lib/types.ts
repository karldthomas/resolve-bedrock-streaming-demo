export type CaseStatus = 'open' | 'pending' | 'awaiting_customer' | 'escalated' | 'resolved'

export type ReviewDecision = 'approved' | 'rejected'
export type ReviewStatus = 'pending' | ReviewDecision

export type ReviewTask = {
  id: string
  level: 'L2'
  status: ReviewStatus
  confidence: number
  riskLevel: 'medium' | 'high'
  reasonCodes: string[]
  summary: string
  requestedAt: string
  notificationSentAt?: string
  notificationChannel?: 'sns'
  reviewer?: string
  reviewedAt?: string
  decisionNote?: string
  question?: string
  response?: {
    agentDecision: string
    agentRationale: string
    customerReply: string
  }
}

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
  reviewScenario?: 'ambiguous_shipping_refund'
  review?: ReviewTask
}

export type CaseSummary = Pick<SupportCase, 'id' | 'status' | 'priority' | 'subject' | 'openedAt'> & {
  customerName: string
  orderNumber: string
  review?: ReviewTask
}

export type ReviewTaskSummary = ReviewTask & {
  caseId: string
  subject: string
  customerName: string
  orderNumber: string
}

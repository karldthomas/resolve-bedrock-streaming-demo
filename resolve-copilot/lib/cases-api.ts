import { authAdapter } from './auth'
import { MOCK_CASES, MOCK_HISTORY } from './mock-data'
import type { CaseStatus, CaseSummary, ReviewDecision, ReviewTask, ReviewTaskSummary, SupportCase } from './types'

const API_BASE_URL = process.env.NEXT_PUBLIC_COPILOT_API_URL?.replace(/\/$/, '')
const store = new Map<string, SupportCase>(MOCK_CASES.map((c) => [c.id, structuredClone(c)]))
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function toSummary(c: SupportCase): CaseSummary {
  return {
    id: c.id,
    status: c.status,
    priority: c.priority,
    subject: c.subject,
    openedAt: c.openedAt,
    customerName: c.customer.name,
    orderNumber: c.order.number,
    review: c.review,
  }
}

async function remoteRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!API_BASE_URL) throw new Error('API is not configured')
  const token = await authAdapter.getIdToken()
  if (!token) throw new Error('SESSION_EXPIRED')
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.message ?? `Request failed (${response.status})`)
  }
  return response.json() as Promise<T>
}

export const casesApi = {
  async listActive(): Promise<CaseSummary[]> {
    if (API_BASE_URL) {
      const body = await remoteRequest<{ items?: CaseSummary[] }>('/cases?view=active')
      return body.items ?? []
    }
    await delay(450)
    return [...store.values()].filter((c) => c.status !== 'resolved').map(toSummary)
  },

  async listHistory(): Promise<CaseSummary[]> {
    if (API_BASE_URL) {
      const body = await remoteRequest<{ items?: CaseSummary[] }>('/cases?view=history')
      return body.items ?? []
    }
    await delay(450)
    return MOCK_HISTORY
  },

  async getCase(id: string): Promise<SupportCase | null> {
    if (API_BASE_URL) return remoteRequest<SupportCase | null>(`/cases/${encodeURIComponent(id)}`)
    await delay(600)
    const found = store.get(id)
    return found ? structuredClone(found) : null
  },

  async findByOrderNumber(orderNumber: string): Promise<SupportCase | null> {
    if (API_BASE_URL) {
      return remoteRequest<SupportCase | null>(`/cases?orderNumber=${encodeURIComponent(orderNumber)}`)
    }
    await delay(400)
    const normalized = orderNumber.replace(/[^0-9]/g, '')
    if (!normalized) return null
    return [...store.values()].find((c) => c.order.number === `#${normalized}`) ?? null
  },

  async updateStatus(id: string, status: CaseStatus): Promise<SupportCase | null> {
    if (API_BASE_URL) {
      return remoteRequest<SupportCase | null>(`/cases/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
    }
    await delay(300)
    const found = store.get(id)
    if (!found) return null
    found.status = status
    return structuredClone(found)
  },

  async startReview(
    id: string,
    input: {
      question: string
      response: { agentDecision: string; agentRationale: string; customerReply: string }
    },
  ): Promise<ReviewTask | null> {
    if (API_BASE_URL) {
      const body = await remoteRequest<{ review?: ReviewTask; status?: string }>(`/cases/${encodeURIComponent(id)}/review`, {
        method: 'POST',
        body: JSON.stringify(input),
      })
      return body.review ?? null
    }

    await delay(350)
    const found = store.get(id)
    if (!found || found.reviewScenario !== 'ambiguous_shipping_refund') return null
    if (found.review?.status === 'pending') return structuredClone(found.review)

    const now = new Date().toISOString()
    found.review = {
      id: `review-${id}`,
      level: 'L2',
      status: 'pending',
      confidence: 0.42,
      riskLevel: 'high',
      reasonCodes: ['MISSING_ELIGIBILITY_FACT', 'POLICY_AMBIGUITY'],
      summary: 'The policy permits a refund only when the paid shipping service is verified, but that fact is missing from the case.',
      requestedAt: now,
      notificationSentAt: now,
      notificationChannel: 'sns',
      question: input.question,
      response: input.response,
    }
    found.status = 'escalated'
    return structuredClone(found.review)
  },

  async listReviews(): Promise<ReviewTaskSummary[]> {
    if (API_BASE_URL) return remoteRequest<ReviewTaskSummary[]>('/reviews?status=pending')
    await delay(350)
    return [...store.values()]
      .filter((c) => c.review?.status === 'pending')
      .map((c) => ({
        ...c.review!,
        caseId: c.id,
        subject: c.subject,
        customerName: c.customer.name,
        orderNumber: c.order.number,
      }))
  },

  async decideReview(id: string, decision: ReviewDecision, decisionNote: string): Promise<ReviewTask | null> {
    if (API_BASE_URL) {
      const body = await remoteRequest<{ review?: ReviewTask }>(`/reviews/${encodeURIComponent(id)}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, decisionNote }),
      })
      return body.review ?? null
    }

    await delay(350)
    const found = [...store.values()].find((c) => c.review?.id === id)
    if (!found?.review || found.review.status !== 'pending') return null
    found.review = {
      ...found.review,
      status: decision,
      reviewer: 'L2 Reviewer',
      reviewedAt: new Date().toISOString(),
      decisionNote: decisionNote.trim() || undefined,
    }
    found.status = decision === 'approved' ? 'open' : 'escalated'
    return structuredClone(found.review)
  },
}

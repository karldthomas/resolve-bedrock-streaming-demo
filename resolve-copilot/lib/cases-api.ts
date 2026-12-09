import { authAdapter } from './auth'
import { MOCK_CASES, MOCK_HISTORY } from './mock-data'
import type { CaseStatus, CaseSummary, SupportCase } from './types'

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
}

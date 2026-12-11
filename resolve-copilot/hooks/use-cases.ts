'use client'

import useSWR from 'swr'
import { casesApi } from '@/lib/cases-api'

export function useActiveCases() {
  return useSWR('cases:active', () => casesApi.listActive())
}

export function useCaseHistory() {
  return useSWR('cases:history', () => casesApi.listHistory())
}

export function useCase(id: string) {
  return useSWR(['case', id], () => casesApi.getCase(id), {
    refreshInterval: (latest) =>
      latest?.review?.status === 'pending' ||
      (latest?.reviewScenario === 'ambiguous_shipping_refund' && !latest.review && latest.status !== 'resolved')
        ? 5000
        : 0,
  })
}

export function useReviewTasks() {
  return useSWR('reviews:pending', () => casesApi.listReviews(), { refreshInterval: 5000 })
}

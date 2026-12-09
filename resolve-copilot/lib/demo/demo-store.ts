'use client'

import { useSyncExternalStore } from 'react'

export type SimulatedStatus = 'none' | 400 | 401 | 403 | 429 | 500 | 503

export type DemoConfig = {
  mockStreaming: boolean
  failAfterChunks: number
  simulatedStatus: SimulatedStatus
  simulateDisconnect: boolean
  failFirstAttemptOnly: boolean
}

export const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === 'true'

const DEFAULT_CONFIG: DemoConfig = {
  mockStreaming: !process.env.NEXT_PUBLIC_COPILOT_API_URL,
  failAfterChunks: 12,
  simulatedStatus: 'none',
  simulateDisconnect: false,
  failFirstAttemptOnly: true,
}

let config: DemoConfig = { ...DEFAULT_CONFIG }
let failuresServed = 0
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export const demoStore = {
  get: () => config,
  set(patch: Partial<DemoConfig>) {
    config = { ...config, ...patch }
    failuresServed = 0
    emit()
  },
  reset() {
    config = { ...DEFAULT_CONFIG }
    failuresServed = 0
    emit()
  },
  /** Decides whether the current mock request should fail, honoring "first attempt only". */
  consumeFailure(): boolean {
    const hasFailure = config.simulatedStatus !== 'none' || config.simulateDisconnect
    if (!hasFailure) return false
    if (config.failFirstAttemptOnly && failuresServed > 0) return false
    failuresServed += 1
    return true
  },
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

const getServerSnapshot = () => DEFAULT_CONFIG

export function useDemoConfig() {
  return useSyncExternalStore(demoStore.subscribe, demoStore.get, getServerSnapshot)
}

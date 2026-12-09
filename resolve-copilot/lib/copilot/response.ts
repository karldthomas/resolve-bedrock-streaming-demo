export type CopilotResponse = {
  agentDecision: string
  agentRationale: string
  customerReply: string
}

const EMPTY_RESPONSE: CopilotResponse = {
  agentDecision: '',
  agentRationale: '',
  customerReply: '',
}

function textValue(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function fromObject(value: Record<string, unknown>): CopilotResponse {
  return {
    agentDecision: textValue(value.agent_decision ?? value.agentDecision ?? value.decision),
    agentRationale: textValue(value.agent_rationale ?? value.agentRationale ?? value.rationale),
    customerReply: textValue(value.customer_reply ?? value.customerReply ?? value.reply),
  }
}

function parseJson(raw: string): CopilotResponse | null {
  const trimmed = raw.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1]
  const candidates = [fenced, trimmed]
  const firstBrace = trimmed.indexOf('{')
  const lastBrace = trimmed.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) candidates.push(trimmed.slice(firstBrace, lastBrace + 1))

  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      const parsed = JSON.parse(candidate) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue
      const response = fromObject(parsed as Record<string, unknown>)
      if (response.agentDecision || response.agentRationale || response.customerReply) return response
    } catch {
      // The response may still be a legacy labeled draft while the model is being updated.
    }
  }
  return null
}

function section(raw: string, labels: string[]) {
  const labelPattern = labels.join('|')
  const start = new RegExp(`(?:^|\\n)\\s*(?:${labelPattern})\\s*:\\s*`, 'i').exec(raw)
  if (!start || start.index === undefined) return ''

  const contentStart = start.index + start[0].length
  const remaining = raw.slice(contentStart)
  const next = /\n\s*(?:Agent answer|Agent decision|Agent rationale|Suggested support reply|Customer reply|Agent-only caveat)\s*:\s*/i.exec(remaining)
  return remaining.slice(0, next?.index ?? remaining.length).trim()
}

function parseLabeled(raw: string): CopilotResponse | null {
  const response: CopilotResponse = {
    agentDecision: section(raw, ['Agent answer', 'Agent decision']),
    agentRationale: section(raw, ['Agent rationale', 'Agent-only caveat']),
    customerReply: section(raw, ['Suggested support reply', 'Customer reply']),
  }
  if (!response.agentDecision && !response.agentRationale && !response.customerReply) return null
  return response
}

function parseTagged(raw: string): CopilotResponse | null {
  const read = (name: string) => {
    const match = raw.match(new RegExp(`\\[${name}\\]([\\s\\S]*?)\\[\\/${name}\\]`, 'i'))
    return match?.[1]?.trim() ?? ''
  }
  const response: CopilotResponse = {
    agentDecision: read('AGENT_DECISION'),
    agentRationale: read('AGENT_RATIONALE'),
    customerReply: read('CUSTOMER_REPLY'),
  }
  if (!response.agentDecision && !response.agentRationale && !response.customerReply) return null
  return response
}

export function parseCopilotResponse(raw: string): CopilotResponse {
  if (!raw.trim()) return EMPTY_RESPONSE
  return parseJson(raw) ?? parseTagged(raw) ?? parseLabeled(raw) ?? { ...EMPTY_RESPONSE, customerReply: raw.trim() }
}

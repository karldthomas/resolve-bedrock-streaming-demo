import { randomUUID } from 'node:crypto'
import {
  AppConfigDataClient,
  GetLatestConfigurationCommand,
  StartConfigurationSessionCommand,
} from '@aws-sdk/client-appconfigdata'
import { BedrockAgentClient, GetPromptCommand } from '@aws-sdk/client-bedrock-agent'
import { BedrockRuntimeClient, ConverseStreamCommand } from '@aws-sdk/client-bedrock-runtime'
import { DynamoDBClient, GetItemCommand } from '@aws-sdk/client-dynamodb'
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { unmarshall } from '@aws-sdk/util-dynamodb'

/*
 * This Lambda is the streaming adapter between the browser and Amazon Bedrock.
 *
 * The browser sends one normal JSON request. The response is streamed in the
 * other direction through API Gateway as server-sent events (SSE). The Lambda
 * also translates Bedrock's model-specific event shape into a small contract
 * understood by the React client: start -> token* -> done or error.
 *
 * There are two important phases in the request:
 *
 * 1. Before response metadata is written, the Lambda can still return a normal
 *    HTTP status such as 400, 404, or 503.
 * 2. After metadata and the first SSE event are written, the HTTP status is
 *    committed. A later model failure must be sent as an SSE error event; it
 *    cannot become a new HTTP 500 response.
 */

// AWS SDK clients are created outside the handler so warm Lambda invocations
// can reuse connections instead of constructing a new client for every request.
const bedrock = new BedrockRuntimeClient({})
const bedrockAgent = new BedrockAgentClient({})
const appConfigData = new AppConfigDataClient({})
const dynamodb = new DynamoDBClient({})
const s3 = new S3Client({})

// API Gateway's Lambda response-streaming integration expects a JSON metadata
// record followed by an eight-byte delimiter before the payload begins.
const RESPONSE_STREAM_DELIMITER = Buffer.alloc(8)
const MAX_QUESTION_LENGTH = 1000
const MAX_MODEL_ATTEMPTS = 2

// AppConfig and Prompt Management are control-plane lookups. Their values are
// cached between warm invocations, while the polling token is refreshed when
// AppConfig says the configuration may have changed.
const appConfigState = { token: null, nextPollAt: 0, config: null }
const promptCache = new Map()

// The managed prompt asks the model for these sections. The router below
// removes the markers and turns the section contents into typed token events,
// allowing the UI to fill three text boxes independently as the model streams.
const RESPONSE_SECTIONS = [
  { field: 'agentDecision', open: '[AGENT_DECISION]', close: '[/AGENT_DECISION]' },
  { field: 'agentRationale', open: '[AGENT_RATIONALE]', close: '[/AGENT_RATIONALE]' },
  { field: 'customerReply', open: '[CUSTOMER_REPLY]', close: '[/CUSTOMER_REPLY]' },
]

const runtime = globalThis.awslambda

function requestHeaders(event) {
  // These headers prevent intermediary buffering and tell the browser to keep
  // consuming the response as a text/event-stream. ALLOWED_ORIGIN is supplied
  // by deployment configuration; it should match the website origin exactly.
  const origin = event?.headers?.origin ?? event?.headers?.Origin
  const configuredOrigin = process.env.ALLOWED_ORIGIN || '*'
  const allowOrigin = configuredOrigin === '*' || configuredOrigin === origin ? configuredOrigin : configuredOrigin
  return {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
    'access-control-allow-origin': allowOrigin,
    vary: 'Origin',
  }
}

function writeMetadata(stream, statusCode, headers) {
  // This is the API Gateway response-streaming envelope, not an SSE event.
  // It must be written before any `event: ...` lines are sent.
  stream.write(
    JSON.stringify({
      statusCode,
      headers,
    }),
  )
  stream.write(RESPONSE_STREAM_DELIMITER)
}

function writeJsonResponse(stream, event, statusCode, body) {
  // Errors discovered before the model response starts can use an ordinary
  // HTTP status and JSON body. The same streaming invocation path is used so
  // API Gateway receives the metadata in the format it expects.
  const origin = event?.headers?.origin ?? event?.headers?.Origin
  const configuredOrigin = process.env.ALLOWED_ORIGIN || '*'
  writeMetadata(stream, statusCode, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    'access-control-allow-origin': configuredOrigin === '*' || configuredOrigin === origin ? configuredOrigin : configuredOrigin,
    vary: 'Origin',
  })
  stream.end(JSON.stringify(body))
}

function writeSse(stream, event, data) {
  // SSE messages are separated by a blank line. JSON in the data field keeps
  // the client contract stable even though Bedrock emits different event
  // objects for content, completion, and model exceptions.
  stream.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

function parseBody(event) {
  // API Gateway may base64-encode the body. Normalize it before validation so
  // the rest of the handler works with the same JavaScript object locally and
  // in AWS.
  if (!event?.body) return {}
  const body = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body
  return JSON.parse(body)
}

function validationError(body) {
  // Validate at the boundary before reading DynamoDB or invoking a model. This
  // keeps malformed requests out of the expensive streaming path.
  if (!body || typeof body !== 'object') return 'Request body must be a JSON object.'
  if (typeof body.caseId !== 'string' || !body.caseId.trim()) return 'caseId is required.'
  if (typeof body.conversationId !== 'string' || !body.conversationId.trim()) return 'conversationId is required.'
  if (typeof body.question !== 'string' || !body.question.trim()) return 'question is required.'
  if (body.question.length > MAX_QUESTION_LENGTH) return `question must be ${MAX_QUESTION_LENGTH} characters or fewer.`
  return null
}

async function loadCase(caseId) {
  // DynamoDB is the authoritative source for the selected synthetic case. A
  // consistent read makes the POC's case context deterministic for a request.
  const result = await dynamodb.send(
    new GetItemCommand({
      TableName: process.env.CASES_TABLE_NAME,
      Key: { caseId: { S: caseId } },
      ConsistentRead: true,
    }),
  )
  return result.Item ? unmarshall(result.Item) : null
}

async function objectBodyToString(body) {
  if (!body) return ''
  if (typeof body.transformToString === 'function') return body.transformToString()
  const chunks = []
  for await (const chunk of body) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

async function loadPolicyContext(supportCase) {
  // Policies are stored as versionable S3 objects. The embedded excerpts are a
  // deliberate resilience fallback so a temporary policy-object read failure
  // does not erase all policy context from the prompt.
  const embedded = Array.isArray(supportCase.policies) ? supportCase.policies : []
  const bucket = process.env.POLICY_BUCKET_NAME
  if (!bucket) return embedded

  return Promise.all(
    embedded.map(async (policy) => {
      try {
        const result = await s3.send(
          new GetObjectCommand({ Bucket: bucket, Key: `policies/${encodeURIComponent(policy.id)}.json` }),
        )
        return JSON.parse(await objectBodyToString(result.Body))
      } catch (error) {
        console.warn(JSON.stringify({ event: 'policy_context_fallback', policyId: policy.id, error: error?.message }))
        return policy
      }
    }),
  )
}

function promptContext(supportCase, policies) {
  // Keep the prompt context scoped to the selected case. The model receives
  // facts and policy data, not access to arbitrary records or AWS credentials.
  return {
    caseId: supportCase.id ?? supportCase.caseId,
    subject: supportCase.subject,
    customer: supportCase.customer,
    order: supportCase.order,
    delivery: supportCase.delivery,
    returns: supportCase.returns,
    warranty: supportCase.warranty,
    policies: policies ?? supportCase.policies,
    conversation: supportCase.messages,
  }
}

function renderPrompt(template, supportCase, policies, question) {
  // Prompt Management owns the instruction text; Lambda supplies only the two
  // runtime variables. Rejecting unresolved variables prevents an incomplete
  // managed prompt from reaching the model.
  const values = {
    case_context: JSON.stringify(promptContext(supportCase, policies), null, 2),
    agent_question: question,
  }
  let rendered = template
  for (const [name, value] of Object.entries(values)) {
    rendered = rendered.replace(new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`, 'g'), value)
  }
  if (/\{\{\s*[A-Za-z0-9_-]+\s*\}\}/.test(rendered)) {
    throw new Error('Managed prompt contains an unsupported unresolved variable.')
  }
  return rendered
}

async function loadRuntimeConfig() {
  // AppConfig lets operators change the active model and generation settings
  // without rebuilding the website. The browser never supplies a model ID.
  const applicationIdentifier = process.env.APPCONFIG_APPLICATION_IDENTIFIER
  const environmentIdentifier = process.env.APPCONFIG_ENVIRONMENT_IDENTIFIER
  const profileIdentifier = process.env.APPCONFIG_PROFILE_IDENTIFIER
  if (!applicationIdentifier || !environmentIdentifier || !profileIdentifier) {
    throw new Error('AppConfig identifiers are not configured.')
  }

  // Reuse a warm-container configuration until AppConfig's polling interval
  // expires. This reduces control-plane calls while still allowing updates.
  if (appConfigState.config && Date.now() < appConfigState.nextPollAt) return appConfigState.config

  try {
    if (!appConfigState.token) {
      const session = await appConfigData.send(
        new StartConfigurationSessionCommand({
          ApplicationIdentifier: applicationIdentifier,
          EnvironmentIdentifier: environmentIdentifier,
          ConfigurationProfileIdentifier: profileIdentifier,
        }),
      )
      appConfigState.token = session.InitialConfigurationToken
    }

    const latest = await appConfigData.send(
      new GetLatestConfigurationCommand({ ConfigurationToken: appConfigState.token }),
    )
    appConfigState.token = latest.NextPollConfigurationToken
    appConfigState.nextPollAt = Date.now() + Math.max(1, latest.NextPollIntervalInSeconds ?? 60) * 1000
    if (latest.Configuration?.length) {
      appConfigState.config = JSON.parse(Buffer.from(latest.Configuration).toString('utf8'))
    }
    if (!appConfigState.config) throw new Error('AppConfig returned no runtime configuration.')
    return appConfigState.config
  } catch (error) {
    appConfigState.token = null
    appConfigState.nextPollAt = Date.now() + 5000
    if (appConfigState.config) {
      // A previously valid configuration is safer than failing every request
      // during a transient AppConfig read failure. The next poll is delayed
      // briefly, and the failure is recorded in the log.
      console.warn(JSON.stringify({ event: 'appconfig_refresh_fallback', error: error?.message }))
      return appConfigState.config
    }
    throw error
  }
}

async function loadManagedPrompt(promptIdentifier, promptVersion) {
  // Prompt versions are immutable. Cache the exact identifier/version pair so
  // a warm Lambda can reuse it, while a new AppConfig version automatically
  // selects a different cache key.
  const cacheKey = `${promptIdentifier}:${promptVersion}`
  if (promptCache.has(cacheKey)) return promptCache.get(cacheKey)
  const result = await bedrockAgent.send(
    new GetPromptCommand({
      promptIdentifier,
      promptVersion,
      includedData: 'ALL_DATA',
    }),
  )
  const template = result.variants?.[0]?.templateConfiguration?.text?.text
  if (!template) throw new Error('Managed prompt has no text template variant.')
  promptCache.set(cacheKey, template)
  return template
}

async function invokeModel(prompt, runtimeConfig) {
  // ConverseStream returns an async iterator of model events. The caller turns
  // content deltas into SSE tokens and maps model exceptions into the client
  // error contract.
  return bedrock.send(
    new ConverseStreamCommand({
      modelId: runtimeConfig.modelId,
      messages: [
        {
          role: 'user',
          content: [{ text: prompt }],
        },
      ],
      inferenceConfig: {
        maxTokens: Number(runtimeConfig.maxTokens ?? 700),
        temperature: Number(runtimeConfig.temperature ?? 0.2),
      },
    }),
  )
}

function statusFromError(error) {
  // Bedrock can expose the useful status through different SDK error fields.
  // Normalize them before applying the retry policy.
  const response = error?.response ?? {}
  const direct = error?.$metadata?.httpStatusCode ?? response?.originalStatusCode
  if (Number.isInteger(direct)) return direct
  if (error?.name === 'ThrottlingException' || error?.name === 'ModelNotReadyException') return 429
  if (error?.name === 'ServiceUnavailableException') return 503
  if (error?.name === 'ModelTimeoutException') return 408
  if (error?.name === 'ValidationException') return 400
  if (error?.name === 'AccessDeniedException') return 403
  if (error?.name === 'ResourceNotFoundException') return 404
  return 500
}

function isRetryableStatus(status) {
  // A retry is bounded and is only useful for transient failures. Validation,
  // access, and not-found errors need a configuration or request correction.
  return status === 408 || status === 429 || status >= 500
}

function errorEventFromBedrock(event) {
  // Streaming failures can arrive as ordinary-looking events in the same
  // Bedrock iterator as content deltas. In particular, model stream errors can
  // carry an originalStatusCode that is more useful than the wrapper type.
  const entries = [
    ['modelStreamErrorException', event?.modelStreamErrorException],
    ['internalServerException', event?.internalServerException],
    ['serviceUnavailableException', event?.serviceUnavailableException],
    ['throttlingException', event?.throttlingException],
    ['modelTimeoutException', event?.modelTimeoutException],
    ['validationException', event?.validationException],
  ]
  const [type, detail] = entries.find(([, value]) => value) ?? []
  if (!detail) return null
  const status = Number(detail.originalStatusCode) || statusFromError({ name: type })
  const retryable = isRetryableStatus(status)
  return {
    code: status === 429 ? 'THROTTLED' : status >= 500 ? 'MODEL_STREAM_INTERRUPTED' : type.toUpperCase(),
    message: detail.originalMessage || detail.message || 'The model stream ended with an error.',
    retryable,
    status,
    originalStatusCode: status,
  }
}

function textFromEvent(event) {
  // ConverseStream content is delivered as a contentBlockDelta. Other events
  // such as messageStop and model exceptions intentionally return no text.
  return event?.contentBlockDelta?.delta?.text ?? ''
}

function suffixPrefixLength(value, marker) {
  const max = Math.min(value.length, marker.length - 1)
  for (let length = max; length > 0; length -= 1) {
    if (value.endsWith(marker.slice(0, length))) return length
  }
  return 0
}

function createResponseRouter() {
  /*
   * Bedrock emits text chunks, so a section marker may be split across two
   * model events. `pending` holds the small suffix needed to recognize a
   * marker; `active` identifies the field currently receiving text.
   *
   * The router deliberately emits typed objects instead of sending the raw
   * markers to the browser:
   *
   *   model text -> { field: 'agentDecision', text: '...' }
   *
   * If a legacy model response has no markers, flush() sends the complete raw
   * output as customerReply so older responses remain usable.
   */
  let pending = ''
  let active = null
  let sawSection = false

  function emit(events, field, text) {
    if (text) events.push({ field, text })
  }

  function feed(text) {
    pending += text
    const events = []

    while (pending.length) {
      if (active) {
        // We are inside one tagged section. Hold a possible partial closing
        // marker, but forward all other text immediately.
        const close = active.close
        const closeIndex = pending.indexOf(close)
        if (closeIndex >= 0) {
          emit(events, active.field, pending.slice(0, closeIndex))
          pending = pending.slice(closeIndex + close.length)
          active = null
          continue
        }

        const keep = suffixPrefixLength(pending, close)
        emit(events, active.field, pending.slice(0, pending.length - keep))
        pending = keep ? pending.slice(-keep) : ''
        break
      }

      let next = null
      for (const section of RESPONSE_SECTIONS) {
        const index = pending.indexOf(section.open)
        if (index >= 0 && (!next || index < next.index)) next = { section, index }
      }

      if (next) {
        // Discard the opening marker and start routing subsequent text to its
        // named UI field. Text before the first marker is intentionally ignored
        // because the managed prompt requires no preamble.
        pending = pending.slice(next.index + next.section.open.length)
        active = next.section
        sawSection = true
        continue
      }

      // No complete opening marker exists yet. Keep only the suffix that could
      // become one when the next Bedrock chunk arrives.
      const keep = Math.max(...RESPONSE_SECTIONS.map((section) => suffixPrefixLength(pending, section.open)))
      pending = keep ? pending.slice(-keep) : pending
      break
    }

    return events
  }

  function flush() {
    const events = []
    // At messageStop, emit the final buffered text. A tagged response should
    // normally have closed its section; the fallback handles an untagged model
    // response without inventing a field-level structure.
    if (active) emit(events, active.field, pending)
    else if (!sawSection) emit(events, 'customerReply', pending)
    pending = ''
    active = null
    return events
  }

  return { feed, flush }
}

async function firstContentStream(prompt, runtimeConfig) {
  /*
   * Do not commit the HTTP response until the model has produced its first
   * content delta. This creates a safe boundary:
   *
   * - a failure before content can be returned as a normal HTTP error and may
   *   be retried without exposing partial text;
   * - once content exists, the iterator and buffered events are handed to the
   *   streaming phase, because retrying there would duplicate visible text.
   */
  let lastFailure = null

  for (let attempt = 1; attempt <= MAX_MODEL_ATTEMPTS; attempt += 1) {
    try {
      const response = await invokeModel(prompt, runtimeConfig)
      if (!response.stream) throw new Error('Bedrock returned no response stream.')

      const iterator = response.stream[Symbol.asyncIterator]()
      const buffered = []
      while (true) {
        const next = await iterator.next()
        if (next.done) {
          lastFailure = {
            code: 'STREAM_ENDED_UNEXPECTEDLY',
            message: 'The model stream ended before it produced a response.',
            retryable: true,
            status: 503,
            originalStatusCode: 503,
          }
          break
        }

        const event = next.value
        const failure = errorEventFromBedrock(event)
        if (failure) {
          // Retry only when no model text has been observed. Once text exists,
          // the caller must emit an in-stream error instead of starting over.
          if (failure.retryable && attempt < MAX_MODEL_ATTEMPTS && buffered.every((item) => !textFromEvent(item))) {
            await new Promise((resolve) => setTimeout(resolve, 250 * attempt))
            lastFailure = failure
            break
          }
          return { iterator, buffered, failure, hasText: buffered.some((item) => Boolean(textFromEvent(item))) }
        }

        buffered.push(event)
        // Return as soon as the first content delta arrives. The caller will
        // write the response metadata and then replay these buffered events.
        if (textFromEvent(event)) return { iterator, buffered, failure: null, hasText: true }
      }
    } catch (error) {
      const status = statusFromError(error)
      lastFailure = {
        code: status === 429 ? 'THROTTLED' : 'MODEL_REQUEST_FAILED',
        message: error?.message || 'The model request failed.',
        retryable: isRetryableStatus(status),
        status,
        originalStatusCode: status,
      }
      if (!lastFailure.retryable || attempt >= MAX_MODEL_ATTEMPTS) break
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt))
    }
  }

  return { iterator: null, buffered: [], failure: lastFailure, hasText: false }
}

function failureInjection() {
  // This deterministic switch makes mid-stream behavior demonstrable without
  // forcing a real Bedrock outage or consuming retry quotas.
  return {
    enabled: process.env.ENABLE_FAILURE_INJECTION === 'true',
    afterChunks: Number(process.env.FAILURE_AFTER_CHUNKS || 0),
    status: Number(process.env.FAILURE_STATUS || 500),
  }
}

async function streamRequest(event, responseStream) {
  // `streamRequest` is the complete application workflow for one copilot
  // question. It deliberately keeps context loading and configuration errors
  // before the response stream is committed.
  const requestId = randomUUID()
  let body
  // Parse and validate at the edge of the Lambda.
  try {
    body = parseBody(event)
  } catch {
    writeJsonResponse(responseStream, event, 400, { code: 'VALIDATION_ERROR', message: 'Request body must be valid JSON.', requestId })
    return
  }

  const invalid = validationError(body)
  if (invalid) {
    writeJsonResponse(responseStream, event, 400, { code: 'VALIDATION_ERROR', message: invalid, requestId })
    return
  }

  // Load the case before opening the model stream so a missing case is a clean
  // 404 rather than an incomplete model response.
  let supportCase
  try {
    supportCase = await loadCase(body.caseId)
  } catch (error) {
    console.error(JSON.stringify({ event: 'case_context_error', requestId, error: error?.message }))
    writeJsonResponse(responseStream, event, 503, { code: 'CONTEXT_UNAVAILABLE', message: 'Case context is temporarily unavailable.', requestId })
    return
  }

  if (!supportCase) {
    writeJsonResponse(responseStream, event, 404, { code: 'CASE_NOT_FOUND', message: 'No matching support case was found.', requestId })
    return
  }

  // Resolve runtime configuration, the immutable managed prompt, policy data,
  // and the final rendered prompt before invoking Bedrock.
  let runtimeConfig
  let managedPrompt
  let policies
  let prompt
  try {
    runtimeConfig = await loadRuntimeConfig()
    const promptIdentifier = runtimeConfig.promptIdentifier || process.env.PROMPT_IDENTIFIER
    const promptVersion = String(runtimeConfig.promptVersion || '')
    if (!promptIdentifier || !promptVersion || !runtimeConfig.modelId) {
      throw new Error('AppConfig runtime configuration is missing model or prompt selection.')
    }
    managedPrompt = await loadManagedPrompt(promptIdentifier, promptVersion)
    policies = await loadPolicyContext(supportCase)
    prompt = renderPrompt(managedPrompt, supportCase, policies, body.question.trim())
  } catch (error) {
    console.error(JSON.stringify({ event: 'runtime_configuration_error', requestId, error: error?.message }))
    writeJsonResponse(responseStream, event, 503, {
      code: 'CONFIGURATION_UNAVAILABLE',
      message: 'Copilot configuration is temporarily unavailable.',
      retryable: true,
      requestId,
    })
    return
  }

  // Establish the pre-stream retry/error boundary described in
  // firstContentStream(). No client-visible bytes have been committed yet.
  const modelResult = await firstContentStream(prompt, runtimeConfig)
  if (!modelResult.hasText) {
    const failure = modelResult.failure ?? {
      code: 'MODEL_REQUEST_FAILED',
      message: 'The model did not produce a response.',
      retryable: true,
      status: 503,
      originalStatusCode: 503,
    }
    writeJsonResponse(responseStream, event, failure.status >= 400 && failure.status < 600 ? failure.status : 503, {
      code: failure.code,
      message: failure.message,
      retryable: failure.retryable,
      requestId,
      originalStatusCode: failure.originalStatusCode,
    })
    console.error(JSON.stringify({ event: 'model_failed_before_stream', requestId, failure }))
    return
  }

  // From this point onward the HTTP status is committed. All normal output and
  // later failures must use the SSE event contract.
  writeMetadata(responseStream, 200, requestHeaders(event))
  writeSse(responseStream, 'start', { requestId })

  const injection = failureInjection()
  let chunkCount = 0
  let complete = false
  let stoppedByFailure = false
  const responseRouter = createResponseRouter()

  const writeRoutedTokens = (text) => {
    // Convert model text into zero or more field-specific SSE token events.
    // One Bedrock chunk can contain a marker, content, and another marker.
    for (const token of responseRouter.feed(text)) {
      writeSse(responseStream, 'token', token)
    }
  }

  const processEvent = (modelEvent) => {
    const failure = errorEventFromBedrock(modelEvent)
    if (failure) {
      // The response has already started, so preserve the committed 200 and
      // tell the client that the visible draft is incomplete.
      writeSse(responseStream, 'error', {
        code: failure.code,
        retryable: failure.retryable,
        complete: false,
        requestId,
        message: failure.message,
        originalStatusCode: failure.originalStatusCode,
      })
      stoppedByFailure = true
      return false
    }

    const text = textFromEvent(modelEvent)
    if (text) {
      chunkCount += 1
      writeRoutedTokens(text)
      if (injection.enabled && injection.afterChunks > 0 && chunkCount >= injection.afterChunks) {
        // Failure injection follows the same application-level error path as a
        // real Bedrock stream failure, which makes the UI behavior testable.
        const retryable = isRetryableStatus(injection.status)
        writeSse(responseStream, 'error', {
          code: injection.status === 429 ? 'THROTTLED' : 'MODEL_STREAM_INTERRUPTED',
          retryable,
          complete: false,
          requestId,
          message: 'Synthetic stream failure injected for the POC.',
          originalStatusCode: injection.status,
        })
        stoppedByFailure = true
        return false
      }
    }

    if (modelEvent?.messageStop) {
      // Only messageStop makes the response complete. Flush the router before
      // sending done so the final buffered characters reach the correct field.
      writeRoutedTokens('')
      for (const token of responseRouter.flush()) writeSse(responseStream, 'token', token)
      writeSse(responseStream, 'done', { complete: true, requestId })
      complete = true
      return false
    }
    return true
  }

  // The first content event was buffered while deciding whether it was safe to
  // commit the response. Replay it before consuming the live iterator.
  for (const modelEvent of modelResult.buffered) {
    if (!processEvent(modelEvent)) break
  }

  if (!complete && !stoppedByFailure && modelResult.iterator) {
    // Continue reading the Bedrock async iterator until messageStop or an
    // exception event ends the stream.
    for await (const modelEvent of { [Symbol.asyncIterator]: () => modelResult.iterator }) {
      if (!processEvent(modelEvent)) break
    }
  }

  if (!complete && !stoppedByFailure) {
    // A closed iterator without messageStop is not a successful completion.
    // Treat it as retryable and keep the partial response non-sendable.
    writeSse(responseStream, 'error', {
      code: 'STREAM_ENDED_UNEXPECTEDLY',
      retryable: true,
      complete: false,
      requestId,
      message: 'The model stream closed before completion.',
      originalStatusCode: 503,
    })
  }

  // Log request metadata, not prompts or generated customer text. The fields
  // below are enough to correlate latency/failure behavior in CloudWatch.
  console.log(
    JSON.stringify({
      event: complete ? 'copilot_stream_complete' : 'copilot_stream_incomplete',
      requestId,
      caseId: body.caseId,
      chunkCount,
      complete,
    }),
  )
  responseStream.end()
}

export const handler = runtime?.streamifyResponse ? runtime.streamifyResponse(streamRequest) : streamRequest

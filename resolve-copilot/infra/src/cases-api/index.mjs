import { DynamoDBClient, QueryCommand, GetItemCommand, UpdateItemCommand } from '@aws-sdk/client-dynamodb'
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb'

/*
 * This Lambda is the buffered case-data API for the support-agent console.
 *
 * The streaming copilot Lambda uses the same DynamoDB table directly when it
 * builds a model prompt. This function serves the browser's ordinary JSON
 * operations: list cases, look up a case, and update a case status.
 *
 * Authentication is enforced by the Cognito authorizer on API Gateway in the
 * SAM service stack. This handler remains focused on routing, validation, and
 * DynamoDB access rather than implementing a second authentication system.
 */

// Create the client outside the handler so warm Lambda invocations can reuse
// the SDK client and its network connections.
const dynamodb = new DynamoDBClient({})
const TABLE_NAME = process.env.CASES_TABLE_NAME

// These statuses define the two console views. The database remains the source
// of truth; this list only controls which records the API queries for each view.
const ACTIVE_STATUSES = ['open', 'pending', 'awaiting_customer', 'escalated']
const ALLOWED_STATUSES = new Set([...ACTIVE_STATUSES, 'resolved'])

function headers(event) {
  // The frontend is hosted separately from the API, so every JSON response
  // includes the configured CORS origin. ALLOWED_ORIGIN is supplied by the
  // deployment configuration and should match the browser origin exactly.
  const origin = event?.headers?.origin ?? event?.headers?.Origin
  const configuredOrigin = process.env.ALLOWED_ORIGIN || '*'
  return {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    'access-control-allow-origin': configuredOrigin === '*' || configuredOrigin === origin ? configuredOrigin : configuredOrigin,
    vary: 'Origin',
  }
}

function response(event, statusCode, body) {
  // Keep response construction in one place so success and error paths use the
  // same JSON, cache-control, and CORS headers.
  return { statusCode, headers: headers(event), body: JSON.stringify(body) }
}

function parseBody(event) {
  // API Gateway may deliver a base64-encoded request body. Normalize it before
  // the status-update validation logic reads `body.status`.
  if (!event?.body) return {}
  return JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body)
}

function queryParams(event) {
  // REST API query parameters are optional for this POC. The default empty
  // object lets listCases choose the active view without special-case checks.
  return event?.queryStringParameters ?? {}
}

function toCase(item) {
  // DynamoDB stores the primary key as `caseId`, while the browser model uses
  // `id`. Normalize the two representations at the API boundary.
  if (!item) return null
  return { ...item, id: item.id ?? item.caseId }
}

function toSummary(item) {
  // List responses contain only the fields needed to render a case card. The
  // full conversation and policy context are fetched only when an agent opens
  // a specific case.
  const supportCase = toCase(item)
  return {
    id: supportCase.id,
    status: supportCase.status,
    priority: supportCase.priority,
    subject: supportCase.subject,
    openedAt: supportCase.openedAt,
    customerName: supportCase.customer?.name ?? supportCase.customerName ?? '',
    orderNumber: supportCase.order?.number ?? supportCase.orderNumber ?? '',
    review: supportCase.review,
  }
}

async function queryByStatus(status) {
  // StatusIndex is a DynamoDB GSI with status as its partition key and openedAt
  // as its sort key. Querying the index avoids scanning the complete table.
  const result = await dynamodb.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: 'StatusIndex',
      KeyConditionExpression: '#status = :status',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: { ':status': { S: status } },
      ScanIndexForward: false,
    }),
  )
  return (result.Items ?? []).map((item) => unmarshall(item))
}

async function listCases(event) {
  // This endpoint supports both the active/history lists and the new-case order
  // lookup. The order lookup is deliberately a separate indexed query because
  // it returns one full case rather than a collection of summaries.
  const params = queryParams(event)
  const orderNumber = params.orderNumber?.replace(/[^0-9]/g, '')
  if (orderNumber) {
    // OrderIndex stores the normalized order number, including the leading '#'
    // used by the synthetic fixtures. Limit the result to one matching case.
    const result = await dynamodb.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        IndexName: 'OrderIndex',
        KeyConditionExpression: '#orderNumber = :orderNumber',
        ExpressionAttributeNames: { '#orderNumber': 'orderNumber' },
        ExpressionAttributeValues: { ':orderNumber': { S: `#${orderNumber}` } },
        Limit: 1,
      }),
    )
    const item = result.Items?.[0]
    return response(event, 200, item ? toCase(unmarshall(item)) : null)
  }

  // Any view other than history defaults to active. This keeps the public API
  // surface small and prevents arbitrary status values from becoming queries.
  const view = params.view === 'history' ? 'history' : 'active'
  const statuses = view === 'history' ? ['resolved'] : ACTIVE_STATUSES
  // Each status is a separate GSI partition. Query them concurrently, then
  // merge and sort them for the UI.
  const groups = await Promise.all(statuses.map((status) => queryByStatus(status)))
  const items = groups
    .flat()
    .map(toSummary)
    .sort((a, b) => String(b.openedAt).localeCompare(String(a.openedAt)))
  return response(event, 200, { items, count: items.length })
}

async function getCase(event) {
  // A case workspace needs the complete record, so use a strongly consistent
  // primary-key read rather than the summary/index path.
  const caseId = event?.pathParameters?.caseId
  if (!caseId) return response(event, 400, { code: 'VALIDATION_ERROR', message: 'caseId is required.' })
  const result = await dynamodb.send(
    new GetItemCommand({
      TableName: TABLE_NAME,
      Key: { caseId: { S: caseId } },
      ConsistentRead: true,
    }),
  )
  return response(event, result.Item ? 200 : 404, result.Item ? toCase(unmarshall(result.Item)) : { code: 'CASE_NOT_FOUND' })
}

async function updateStatus(event) {
  // Status changes are the only write in this Lambda. The allow-list protects
  // the state machine from arbitrary values supplied by the browser.
  const caseId = event?.pathParameters?.caseId
  let body
  try {
    body = parseBody(event)
  } catch {
    return response(event, 400, { code: 'VALIDATION_ERROR', message: 'Request body must be valid JSON.' })
  }
  if (!caseId || !ALLOWED_STATUSES.has(body.status)) {
    return response(event, 400, { code: 'VALIDATION_ERROR', message: 'A valid case ID and status are required.' })
  }

  let result
  try {
    // attribute_exists prevents UpdateItem from creating a new case when a
    // caller supplies an unknown ID. Return the updated item for the UI.
    result = await dynamodb.send(
      new UpdateItemCommand({
        TableName: TABLE_NAME,
        Key: { caseId: { S: caseId } },
        UpdateExpression: 'SET #status = :status',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: marshall({ ':status': body.status }),
        ConditionExpression: 'attribute_exists(caseId)',
        ReturnValues: 'ALL_NEW',
      }),
    )
  } catch (error) {
    if (error?.name === 'ConditionalCheckFailedException') {
      // DynamoDB reports the failed existence condition as a conditional-check
      // error; expose the domain-level 404 expected by the frontend.
      return response(event, 404, { code: 'CASE_NOT_FOUND' })
    }
    throw error
  }
  return response(event, result.Attributes ? 200 : 404, result.Attributes ? toCase(unmarshall(result.Attributes)) : { code: 'CASE_NOT_FOUND' })
}

export async function handler(event) {
  // API Gateway proxy events differ slightly between REST API and HTTP API
  // shapes, so accept both httpMethod/resource and requestContext.routeKey.
  try {
    const method = event?.httpMethod ?? event?.requestContext?.http?.method
    const resource = event?.resource ?? event?.routeKey ?? ''
    if (method === 'GET' && resource === '/cases') return await listCases(event)
    if (method === 'GET' && resource === '/cases/{caseId}') return await getCase(event)
    if (method === 'PATCH' && resource === '/cases/{caseId}/status') return await updateStatus(event)
    // Keep unknown routes a normal 404 rather than allowing them to reach the
    // database layer.
    return response(event, 404, { code: 'NOT_FOUND', message: 'Route not found.' })
  } catch (error) {
    // Return a generic message to the browser while logging only the error
    // message needed for operational diagnosis. Do not expose case data or
    // internal DynamoDB details in a client response.
    console.error(JSON.stringify({ event: 'cases_api_error', error: error?.message }))
    return response(event, 500, { code: 'INTERNAL_ERROR', message: 'The case service is temporarily unavailable.' })
  }
}

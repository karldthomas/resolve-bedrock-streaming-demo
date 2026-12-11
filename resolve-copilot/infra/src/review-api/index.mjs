import {
  DynamoDBClient,
  GetItemCommand,
  QueryCommand,
  UpdateItemCommand,
} from '@aws-sdk/client-dynamodb'
import { SendTaskSuccessCommand, SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn'
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb'

/*
 * This is the browser-facing side of the human-in-the-loop workflow.
 *
 * SNS is intentionally not exposed to the browser. The browser reads the
 * durable review task from DynamoDB through these authenticated routes, while
 * this function is also the callback endpoint that releases the waiting
 * Step Functions task after an L2 reviewer records a decision.
 */

const dynamodb = new DynamoDBClient({})
const stepfunctions = new SFNClient({})
const CASES_TABLE_NAME = process.env.CASES_TABLE_NAME
const REVIEW_TASKS_TABLE_NAME = process.env.REVIEW_TASKS_TABLE_NAME
const REVIEW_STATE_MACHINE_ARN = process.env.REVIEW_STATE_MACHINE_ARN

function headers(event) {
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
  return { statusCode, headers: headers(event), body: JSON.stringify(body) }
}

function parseBody(event) {
  if (!event?.body) return {}
  return JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body)
}

function claim(event, ...names) {
  const authorizer = event?.requestContext?.authorizer ?? {}
  const claims = authorizer.claims ?? authorizer
  for (const name of names) {
    if (claims?.[name]) return String(claims[name])
  }
  return 'Authenticated L2 reviewer'
}

function publicReview(item) {
  if (!item) return null
  return {
    id: item.reviewId,
    level: item.level,
    status: item.status,
    confidence: item.confidence,
    riskLevel: item.riskLevel,
    reasonCodes: item.reasonCodes ?? [],
    summary: item.summary,
    requestedAt: item.requestedAt,
    notificationSentAt: item.notificationSentAt,
    notificationChannel: item.notificationChannel,
    reviewer: item.reviewer,
    reviewedAt: item.reviewedAt,
    decisionNote: item.decisionNote,
    question: item.question,
    response: item.response,
  }
}

function reviewSummary(item, caseItem) {
  const review = publicReview(item)
  return {
    ...review,
    caseId: item.caseId,
    subject: caseItem?.subject ?? item.caseId,
    customerName: caseItem?.customer?.name ?? '',
    orderNumber: caseItem?.order?.number ?? caseItem?.orderNumber ?? '',
  }
}

async function getReview(reviewId) {
  const result = await dynamodb.send(
    new GetItemCommand({
      TableName: REVIEW_TASKS_TABLE_NAME,
      Key: { reviewId: { S: reviewId } },
      ConsistentRead: true,
    }),
  )
  return result.Item ? unmarshall(result.Item) : null
}

async function getCase(caseId) {
  const result = await dynamodb.send(
    new GetItemCommand({
      TableName: CASES_TABLE_NAME,
      Key: { caseId: { S: caseId } },
      ConsistentRead: true,
    }),
  )
  return result.Item ? unmarshall(result.Item) : null
}

async function startReview(event) {
  const caseId = event?.pathParameters?.caseId
  let body
  try {
    body = parseBody(event)
  } catch {
    return response(event, 400, { code: 'VALIDATION_ERROR', message: 'Request body must be valid JSON.' })
  }

  if (!caseId || typeof body.question !== 'string' || !body.question.trim() || !body.response || typeof body.response !== 'object') {
    return response(event, 400, { code: 'VALIDATION_ERROR', message: 'caseId, question, and response are required.' })
  }

  const caseItem = await getCase(caseId)
  if (!caseItem) return response(event, 404, { code: 'CASE_NOT_FOUND' })
  if (caseItem.review?.status === 'pending') {
    return response(event, 200, { status: 'pending', review: caseItem.review })
  }

  const reviewId = `review-${caseId}-${Date.now()}`
  const executionName = `review-${caseId}-${Date.now()}`
  const execution = await stepfunctions.send(
    new StartExecutionCommand({
      stateMachineArn: REVIEW_STATE_MACHINE_ARN,
      name: executionName,
      input: JSON.stringify({
        reviewId,
        caseId,
        reviewScenario: caseItem.reviewScenario,
        question: body.question.trim(),
        response: {
          agentDecision: String(body.response.agentDecision ?? ''),
          agentRationale: String(body.response.agentRationale ?? ''),
          customerReply: String(body.response.customerReply ?? ''),
        },
      }),
    }),
  )

  return response(event, 202, { status: 'started', review: null, reviewId, executionArn: execution.executionArn })
}

async function listReviews(event) {
  const status = event?.queryStringParameters?.status || 'pending'
  if (!['pending', 'approved', 'rejected'].includes(status)) {
    return response(event, 400, { code: 'VALIDATION_ERROR', message: 'Unsupported review status.' })
  }

  const result = await dynamodb.send(
    new QueryCommand({
      TableName: REVIEW_TASKS_TABLE_NAME,
      IndexName: 'StatusIndex',
      KeyConditionExpression: '#status = :status',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: { ':status': { S: status } },
      ScanIndexForward: false,
    }),
  )
  const tasks = (result.Items ?? []).map((item) => unmarshall(item))
  const summaries = await Promise.all(
    tasks.map(async (task) => reviewSummary(task, await getCase(task.caseId))),
  )
  return response(event, 200, summaries)
}

async function getReviewRoute(event) {
  const reviewId = event?.pathParameters?.reviewId
  if (!reviewId) return response(event, 400, { code: 'VALIDATION_ERROR', message: 'reviewId is required.' })
  const task = await getReview(reviewId)
  return response(event, task ? 200 : 404, task ? publicReview(task) : { code: 'REVIEW_NOT_FOUND' })
}

async function decideReview(event) {
  const reviewId = event?.pathParameters?.reviewId
  let body
  try {
    body = parseBody(event)
  } catch {
    return response(event, 400, { code: 'VALIDATION_ERROR', message: 'Request body must be valid JSON.' })
  }
  if (!reviewId || !['approved', 'rejected'].includes(body.decision)) {
    return response(event, 400, { code: 'VALIDATION_ERROR', message: 'A valid review ID and decision are required.' })
  }
  if (body.decisionNote !== undefined && typeof body.decisionNote !== 'string') {
    return response(event, 400, { code: 'VALIDATION_ERROR', message: 'decisionNote must be text.' })
  }

  const task = await getReview(reviewId)
  if (!task) return response(event, 404, { code: 'REVIEW_NOT_FOUND' })
  if (task.status !== 'pending') return response(event, 409, { code: 'REVIEW_ALREADY_DECIDED' })

  const reviewer = claim(event, 'name', 'email', 'cognito:username', 'sub')
  const reviewedAt = new Date().toISOString()
  const decisionNote = String(body.decisionNote ?? '').trim()
  const setParts = ['#status = :status', 'reviewer = :reviewer', 'reviewedAt = :reviewedAt']
  const expressionAttributeValues = {
    ':status': body.decision,
    ':pending': 'pending',
    ':reviewer': reviewer,
    ':reviewedAt': reviewedAt,
  }
  let updateExpression = `SET ${setParts.join(', ')}`
  if (decisionNote) {
    updateExpression += ', decisionNote = :decisionNote'
    expressionAttributeValues[':decisionNote'] = decisionNote
  } else {
    updateExpression += ' REMOVE decisionNote'
  }

  try {
    await dynamodb.send(
      new UpdateItemCommand({
        TableName: REVIEW_TASKS_TABLE_NAME,
        Key: { reviewId: { S: reviewId } },
        UpdateExpression: updateExpression,
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: marshall(expressionAttributeValues),
        ConditionExpression: '#status = :pending',
      }),
    )
  } catch (error) {
    if (error?.name === 'ConditionalCheckFailedException') {
      return response(event, 409, { code: 'REVIEW_ALREADY_DECIDED' })
    }
    throw error
  }

  const updated = {
    ...task,
    status: body.decision,
    reviewer,
    reviewedAt,
    ...(decisionNote ? { decisionNote } : {}),
  }
  const caseReview = publicReview(updated)
  await dynamodb.send(
    new UpdateItemCommand({
      TableName: CASES_TABLE_NAME,
      Key: { caseId: { S: task.caseId } },
      UpdateExpression: 'SET #status = :caseStatus, #review = :review',
      ExpressionAttributeNames: { '#status': 'status', '#review': 'review' },
      ExpressionAttributeValues: marshall({
        ':caseStatus': body.decision === 'approved' ? 'open' : 'escalated',
        ':review': caseReview,
      }),
      ConditionExpression: 'attribute_exists(caseId)',
    }),
  )

  try {
    await stepfunctions.send(
      new SendTaskSuccessCommand({
        taskToken: task.taskToken,
        output: JSON.stringify({
          reviewId,
          status: body.decision,
          decisionNote: decisionNote || undefined,
          reviewer,
          reviewedAt,
        }),
      }),
    )
  } catch (error) {
    // The durable review and case records are already updated. Log a callback
    // failure for operators without turning a successful reviewer action into
    // an opaque browser error.
    console.error(JSON.stringify({ event: 'review_callback_error', reviewId, error: error?.message }))
  }

  return response(event, 200, { review: caseReview })
}

export async function handler(event) {
  try {
    const method = event?.httpMethod ?? event?.requestContext?.http?.method
    const resource = event?.resource ?? event?.routeKey ?? ''
    if (method === 'POST' && resource === '/cases/{caseId}/review') return await startReview(event)
    if (method === 'GET' && resource === '/reviews') return await listReviews(event)
    if (method === 'GET' && resource === '/reviews/{reviewId}') return await getReviewRoute(event)
    if (method === 'POST' && resource === '/reviews/{reviewId}/decision') return await decideReview(event)
    return response(event, 404, { code: 'NOT_FOUND', message: 'Route not found.' })
  } catch (error) {
    console.error(JSON.stringify({ event: 'review_api_error', error: error?.message }))
    return response(event, 500, { code: 'INTERNAL_ERROR', message: 'The review service is temporarily unavailable.' })
  }
}

import { DynamoDBClient, PutItemCommand, UpdateItemCommand } from '@aws-sdk/client-dynamodb'
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns'
import { marshall } from '@aws-sdk/util-dynamodb'

const dynamodb = new DynamoDBClient({})
const sns = new SNSClient({})
const REVIEW_TASKS_TABLE_NAME = process.env.REVIEW_TASKS_TABLE_NAME
const CASES_TABLE_NAME = process.env.CASES_TABLE_NAME
const REVIEW_NOTIFICATION_TOPIC_ARN = process.env.REVIEW_NOTIFICATION_TOPIC_ARN

function publicReview(input) {
  return {
    id: input.reviewId,
    level: 'L2',
    status: 'pending',
    confidence: input.assessment.confidence,
    riskLevel: input.assessment.riskLevel,
    reasonCodes: input.assessment.reasonCodes,
    summary: input.assessment.summary,
    requestedAt: input.requestedAt,
    notificationSentAt: input.notificationSentAt,
    notificationChannel: 'sns',
    question: input.question,
    response: input.response,
  }
}

export async function handler(event = {}) {
  const input = event.input ?? {}
  const requestedAt = new Date().toISOString()
  const review = publicReview({ ...input, requestedAt, notificationSentAt: requestedAt })
  const task = {
    ...review,
    reviewId: review.id,
    caseId: input.caseId,
    taskToken: event.taskToken,
    executionArn: event.executionArn,
  }

  await dynamodb.send(
    new PutItemCommand({
      TableName: REVIEW_TASKS_TABLE_NAME,
      Item: marshall(task, { removeUndefinedValues: true }),
      ConditionExpression: 'attribute_not_exists(reviewId)',
    }),
  )

  await dynamodb.send(
    new UpdateItemCommand({
      TableName: CASES_TABLE_NAME,
      Key: { caseId: { S: input.caseId } },
      UpdateExpression: 'SET #status = :status, #review = :review',
      ExpressionAttributeNames: { '#status': 'status', '#review': 'review' },
      ExpressionAttributeValues: marshall({ ':status': 'escalated', ':review': review }),
      ConditionExpression: 'attribute_exists(caseId)',
    }),
  )

  await sns.send(
    new PublishCommand({
      TopicArn: REVIEW_NOTIFICATION_TOPIC_ARN,
      Subject: `L2 review required: ${input.caseId}`,
      Message: JSON.stringify({
        event: 'l2_review_requested',
        reviewId: review.id,
        caseId: input.caseId,
        confidence: review.confidence,
        riskLevel: review.riskLevel,
        reasonCodes: review.reasonCodes,
        summary: review.summary,
        message: 'Open the Resolve Copilot console and select L2 reviews to review this case.',
      }),
    }),
  )

  return {
    reviewId: review.id,
    status: 'pending',
    notificationSentAt: requestedAt,
  }
}

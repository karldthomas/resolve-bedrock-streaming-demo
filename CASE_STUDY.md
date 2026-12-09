# Case study: resilient streaming customer-support copilot

## Executive summary

An online retailer wants to help customer-service agents answer delivery, return, and warranty questions faster. The agent enters a customer question in a browser; an AWS-hosted copilot retrieves the relevant order and policy context, asks a foundation model for a suggested reply, and streams the draft back as it is generated.

The POC focuses on the part that is easy to get wrong: the model can send several chunks successfully and then emit an error. At that point the HTTP response has already started, so the system cannot replace the response with an ordinary HTTP 500 or resume from the last token. The application must classify the embedded error, mark the draft as incomplete, and either retry the entire generation or show a safe fallback message.

The recommended user experience is:

> “The draft was interrupted before it was complete. Regenerate.”

The agent can retry or write the answer manually. The UI must never present a partial model response as a final recommendation and must never auto-send it to the customer.

## Business scenario

Support agents handle questions such as:

- “Where is order 1842, and what can I tell the customer about the delay?”
- “Is this item eligible for a return after 45 days?”
- “The replacement arrived damaged. What is the next step under our policy?”

The copilot should produce a concise, editable draft that cites the order facts and the applicable policy. It is an assistive tool: the human agent remains responsible for approving and sending the reply.

Streaming is valuable because the agent sees useful text quickly instead of waiting for the entire answer. Streaming also exposes a distinct reliability problem: a response that looks nearly complete may actually have been interrupted in the middle of a sentence, policy condition, or refund instruction.

## POC objective

Prove that the application can:

1. Stream a Bedrock response through API Gateway and Lambda.
2. Translate Bedrock stream events into a small client-facing event contract.
3. Detect errors embedded after normal content chunks.
4. Use `originalStatusCode` to distinguish retryable failures from request or permission errors.
5. Prevent an incomplete draft from being labelled complete.
6. Retry the full generation or present a fallback without duplicating text.
7. Capture enough telemetry to explain every interrupted request.

## Proposed AWS architecture

```mermaid
flowchart LR
    UI[Agent web app] -->|POST /copilot/stream| APIGW[API Gateway REST API\nresponse transfer: STREAM]
    APIGW --> L[Lambda\nCopilotStreamFn]
    L --> DDB[(DynamoDB\nmock orders and cases)]
    L --> S3[(S3\npolicy documents)]
    L --> PM[Bedrock Prompt Management\nversioned prompt]
    L --> AC[AWS AppConfig\nactive model selection]
    AC -->|selected modelId| B[Amazon Bedrock\nfoundation model]
    L -->|ConverseStream| B
    L --> CW[CloudWatch Logs and metrics]
```

### Components

| Component | POC responsibility |
| --- | --- |
| Agent web app | Sends the question, renders token events, disables “Send to customer” until a complete response exists, and exposes retry/fallback states. |
| API Gateway REST API | Exposes `POST /copilot/stream` and streams the Lambda proxy response to the browser. Configure response transfer mode as `STREAM`. |
| `CopilotStreamFn` Lambda | Validates input, loads case and policy context, reads the active AppConfig model selection and Prompt Management version, invokes Bedrock, maps events to SSE, classifies failures, and emits completion or error events. |
| DynamoDB | Holds a small set of synthetic orders, customers, and case records for repeatable tests. |
| S3 | Holds versionable return, delivery, and warranty policy documents. A later iteration can replace this with Bedrock Knowledge Bases. |
| Bedrock Prompt Management | Stores the grounded support-drafting prompt as an immutable version with variables for case context and the agent question. |
| AWS AppConfig | Stores and deploys the active model ID, prompt version, and generation settings without putting model selection in the browser request. |
| Amazon Bedrock | Generates the suggested response with `ConverseStream` using the model selected by AppConfig and the managed prompt rendered with runtime context. |
| CloudWatch | Records request ID, case ID, model ID, chunk count, time to first token, completion state, error type, original status code, and retry count. Do not log customer PII or full prompts in the POC logs. |

API Gateway response streaming is a REST API capability for proxy integrations, including Lambda proxy integrations. Request streaming is not required for this POC: the question and context are sent in the initial request, while only the model response is streamed back.

### Mapping to the supplied diagrams

The case study applies the concepts shown in [`picts.md`](picts.md) as follows:

| Reference | POC interpretation |
| --- | --- |
| [`image.png`](image.png), [`image-5.png`](image-5.png) | API Gateway → Lambda → AppConfig/Prompt Management → Bedrock → foundation-model endpoint. |
| [`image-1.png`](image-1.png) | The normal token/chunk stream rendered in the agent UI. |
| [`image-2.png`](image-2.png) | A stream can stop after partial output; the UI must distinguish incomplete text from a completed draft. |
| [`image-3.png`](image-3.png) | Parse the embedded model-stream error and inspect `originalStatusCode`. |
| [`image-4.png`](image-4.png) | Retry `5xx` and throttling failures within a bounded budget; do not retry ordinary `4xx` failures. |
| [`image-6.png`](image-6.png) | A partial Bedrock response cannot be resumed; perform a full retry or use a fallback. |

## Client-facing event contract

The Lambda should hide model-specific event shapes from the browser. Every response uses `text/event-stream` with one JSON object per event.

### Normal response

```text
event: start
data: {"requestId":"req-123"}

event: token
data: {"text":"I found the order"}

event: token
data: {"text":" and it is delayed by two days."}

event: done
data: {"complete":true,"requestId":"req-123"}

```

The client only enables the final “Use draft” action after receiving `done` with `complete: true`.

### Interrupted response

```text
event: token
data: {"text":"The replacement is eligible for"}

event: error
data: {"code":"MODEL_STREAM_INTERRUPTED","retryable":true,"complete":false,"requestId":"req-123"}

```

The client discards the interrupted draft from the sendable reply area, preserves it only as diagnostic UI if useful, and offers “Regenerate.” The client must not wait for an HTTP status change after streaming has started; the error is part of the stream.

## Error-handling policy

Bedrock streaming responses can contain normal content events and exception events in the same event stream. For `modelStreamErrorException`, the important field is `originalStatusCode`, not only the outer stream exception type.

| Failure | Classification | POC behavior |
| --- | --- | --- |
| Invalid input, malformed prompt, or policy validation failure (`400`) | Non-retryable | If no bytes have been sent, return a normal `4xx`. If streaming has started, emit `error` with `retryable: false` and ask the agent to correct the request. |
| Access denied or missing model (`403`/`404`) | Non-retryable configuration failure | Emit a generic fallback to the client; log the detailed cause and alert the operator. Do not retry on every user request. |
| Throttling (`429`) | Retryable, bounded | Retry the entire model request once with exponential backoff and jitter, subject to a request deadline. If the retry fails, emit a retryable fallback. |
| Bedrock or model internal failure (`500`/other `5xx`) | Retryable, bounded | Retry the entire generation once. Do not attempt to resume from a token offset. |
| Service unavailable (`503`) | Retryable, bounded | Same full-retry policy as a `5xx`; then show “Regenerate.” |
| Model timeout (`408`) | Usually retryable | Retry once only if the request deadline permits; otherwise show the fallback and record the timeout. |
| Connection closed with no terminal event | Unknown interruption | Mark the response incomplete. The client can offer a full retry; do not mark it complete. |

The initial HTTP response status and the in-stream failure are separate cases:

- Before the first response bytes: return a normal status such as `400`, `403`, `429`, or `500`.
- After the first response bytes: the status is already committed. Send an application-level `error` event and close the stream.

The POC should use a small retry budget, for example one full retry, a short deadline, and jittered backoff. Automatic retries must not create duplicate customer-facing text because the original partial draft is discarded before the new attempt is rendered.

## Request shape

```json
{
  "conversationId": "conv-42",
  "caseId": "case-1842",
  "question": "What should I tell the customer about the delayed delivery?"
}
```

Lambda loads only the synthetic records required for the case and constructs a prompt with explicit boundaries:

```text
You are a customer-support drafting assistant.
Use only the order facts and policy context below.
Do not promise a refund, replacement, delivery date, or exception unless the policy supports it.
Write a concise draft for a human agent to review. Do not address the customer by name unless supplied.

ORDER FACTS:
...

POLICY CONTEXT:
...

AGENT QUESTION:
...
```

The boundary text is maintained in an immutable Amazon Bedrock Prompt
Management version rather than in Lambda source. The Lambda retrieves that
version with `GetPrompt`, fills `{{case_context}}` and `{{agent_question}}`,
and invokes the `modelId` currently deployed through AWS AppConfig. The
browser cannot choose a model; the Lambda IAM policy only allows the model and
inference-profile ARNs supplied in the deployment allowlist.

## Stream-processing logic

The adapter in `CopilotStreamFn` should follow this state machine:

```text
START
  -> validate request
  -> load context
  -> open Bedrock stream
  -> emit start

For each Bedrock event:
  chunk/content delta       -> emit token; increment chunk count
  normal stop/complete      -> emit done(complete=true); close
  model stream error        -> inspect originalStatusCode
  other exception event     -> classify by status/type

On retryable error:
  if no client bytes: retry before starting the response
  if bytes already sent: emit error(complete=false), close, and let the client start a new full attempt

On non-retryable error:
  emit error(complete=false), close, and do not retry
```

For a deterministic POC, add a failure-injection switch in the Bedrock adapter, such as `FAIL_AFTER_CHUNKS=3` and `FAILURE_STATUS=500`. The switch should generate the same internal error object as a Bedrock event. This makes mid-stream behavior testable without trying to force a production service outage or exhaust account quotas.

## Demonstration script

The demo should be repeatable from the browser or a small test client:

1. Submit a normal delivery-delay question and show the response arriving token by token.
2. Set `FAIL_AFTER_CHUNKS=3` and `FAILURE_STATUS=500`. Show that three chunks arrive, the draft is marked incomplete, and a full retry is offered.
3. Repeat with `FAILURE_STATUS=429`. Show bounded backoff and at most one retry.
4. Repeat with `FAILURE_STATUS=400`. Show no retry and a corrective error state.
5. Force a failure before the first chunk. Show a normal HTTP error response.
6. Close the browser connection during generation. Verify that no response is stored as complete.
7. Inspect CloudWatch and correlate the UI request ID with the Lambda log entry and the final outcome.

## Acceptance criteria

The POC is successful when:

- A normal request streams visible text through API Gateway and Lambda.
- The UI never enables the final send action before a terminal completion event.
- A synthetic error after partial output produces exactly one incomplete-response state, with no duplicated text.
- `500`, `503`, and `429` follow the bounded retry policy; `400`, `403`, and `404` do not.
- A retry starts a new complete generation rather than attempting token-level resumption.
- The active model can be changed through AppConfig without rebuilding the website, while the prompt remains pinned to an immutable Prompt Management version.
- Interrupted, timed-out, and disconnected streams are distinguishable in logs.
- Logs contain request ID, case ID, status classification, chunk count, latency, and retry count without customer PII.
- A human agent can always discard the draft and continue manually.

## Security, privacy, and cost guardrails

- Use synthetic customer and order data for the POC.
- Give Lambda only the Bedrock streaming permission and read access to the specific mock data resources it needs.
- Keep the model ID, region, retry limits, and failure-injection switch in environment configuration; do not accept a model ID directly from the browser.
- Add authentication before exposing the endpoint beyond a private test environment.
- Redact prompts and generated text from ordinary logs; log hashes, IDs, sizes, and classifications instead.
- Set Lambda, API Gateway, and client deadlines explicitly and add a CloudWatch alarm for elevated retry or incomplete-stream rates.
- Add an AWS Budgets alert before load testing. Keep the test volume small and use synthetic failures for most resilience tests.

## Follow-on production work

The POC deliberately keeps retrieval simple. A production version would add authenticated case access, a governed policy knowledge base, prompt/version tracking, evaluation datasets, content safety controls, audit records, human feedback, and a durable record of only the final agent-approved message. It should also test the selected model and region under realistic concurrency, latency, quota, and cost assumptions.

## AWS references

- [Stream the integration response for proxy integrations in API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/response-transfer-mode.html)
- [Set up a Lambda proxy integration with payload response streaming](https://docs.aws.amazon.com/apigateway/latest/developerguide/response-transfer-mode-lambda.html)
- [Amazon Bedrock `ConverseStream` API reference](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ConverseStream.html)
- [Amazon Bedrock `InvokeModelWithResponseStream` API reference](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_InvokeModelWithResponseStream.html)
- [Amazon Bedrock Prompt Management versions](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-management-deploy.html)
- [AWS AppConfig data-plane retrieval](https://docs.aws.amazon.com/appconfig/latest/userguide/about-data-plane.html)
- [Boto3 Bedrock streaming event shape](https://docs.aws.amazon.com/boto3/latest/reference/services/bedrock-runtime/client/invoke_model_with_response_stream.html)


# Resolve Copilot deployment plan

Status: implemented and deployed through the repository's SAM-only deployment
path using the existing `NoTurningBack` account/profile.

Deployment record (2026-12-11, `us-east-1`): the full manifest run completed
with `AWS_PROFILE=NoTurningBack`. The data, service, and web stacks are healthy;
the live site is [https://d3qhgxkby9xdjx.cloudfront.net](https://d3qhgxkby9xdjx.cloudfront.net),
the review table is `ACTIVE`, the review state machine is `ACTIVE`, and the
deployed confidence assessor returns the seeded `0.42` result for `case-1850`.
The explicit SAM artifact bucket used for this account is
`aws-sam-cli-managed-default-samclisourcebucket-6q32q0h5rpa3`.

This plan models the deployment of the Next.js website in `resolve-copilot` as a
small AWS proof of concept using the `aws-sam-deployment` workflow. Every
CloudFormation stack write will use `sam build` followed by `sam deploy`.
There will be no direct `aws cloudformation deploy`, `create-stack`, or
`update-stack` path.

## 1. Goal

Deploy the Resolve Copilot website and its streaming backend so that an
administrator-provisioned support agent can:

- sign in with Amazon Cognito;
- browse synthetic customer-support cases and order context;
- request an AI-generated draft through `POST /copilot/stream`;
- receive the Amazon Bedrock response as server-sent events; and
- see an incomplete-response state when Bedrock fails after content has already
  started streaming.

The website intentionally has no registration, account-creation, forgot-
password, or password-reset flow. User lifecycle management remains an
administrator responsibility.

## 2. Current application assessment

The application source is the Next.js project at `resolve-copilot`. It already
contains:

- Next.js App Router pages for login, cases, history, settings, and a case
  workspace;
- a Cognito adapter using a public app client and browser-side sign-in;
- a mock-auth fallback when Cognito environment variables are absent;
- a mock case API backed by the data in `lib/mock-data.ts`;
- an SSE parser and `useCopilotStream()` hook with `start`, `token`, `done`, and
  `error` events;
- retry handling for pre-token failures and incomplete-response handling after
  tokens have been received; and
- a demo panel that can simulate `400`, `401`, `403`, `429`, `500`, `503`, and
  network-disconnect failures.

The repository now contains the repo-local infrastructure templates, Lambda
source, configuration, fixtures, and SAM orchestration layer described below.
The browser still never receives AWS credentials; it only sends a Cognito ID
token to the protected API.

### Frontend hosting decision

The site is predominantly client-rendered and is a good fit for a static
export to an S3 bucket behind CloudFront. The implementation must make the
following small deployment changes:

1. Set `output: 'export'` in `next.config.mjs`.
2. Keep `images.unoptimized` enabled for static hosting.
3. Add `generateStaticParams()` for the finite demo case IDs used by the POC,
   or convert the case route to a client-side query/lookup route if new case
   IDs must be created at runtime.
4. Build to `out/` with the Cognito and API URL values injected at build time.

If production requires arbitrary server-rendered case routes, static S3
hosting should be replaced by a separately modeled Next.js runtime. That is
outside this POC; the current mock case set makes static export sufficient for
the first demonstration.

## 3. Target architecture

```mermaid
flowchart LR
    Agent[Support agent browser]
    CDN[CloudFront\nprivate S3 origin]
    Site[(S3 frontend bucket)]
    Cognito[Amazon Cognito\nadmin-provisioned users]
    API[API Gateway REST API\nCognito authorizer]
    Stream[CopilotStreamFn\nLambda response streaming]
    Cases[CasesApiFn\nLambda buffered API]
    Bedrock[Amazon Bedrock\nConverseStream]
    Prompt[Bedrock Prompt Management\nversioned template]
    Config[AWS AppConfig\nmodel selection]
    DB[(DynamoDB\nsynthetic cases/orders)]
    Reviews[(DynamoDB\nL2 review tasks)]
    Policies[(S3\npolicy documents)]
    Workflow[Step Functions\ncallback workflow]
    SNS[Amazon SNS\nreview notification]
    ReviewApi[ReviewApiFn\nqueue and decision API]
    Logs[CloudWatch Logs\nand alarms]

    Agent --> CDN
    CDN --> Site
    Agent -->|Bearer ID token| API
    Agent -->|sign-in| Cognito
    API --> Stream
    API --> Cases
    API --> ReviewApi
    Stream --> Config
    Stream --> Prompt
    Stream -->|selected model| Bedrock
    Stream --> DB
    Stream --> Policies
    Cases --> DB
    ReviewApi --> Reviews
    ReviewApi --> DB
    ReviewApi --> Workflow
    Workflow --> Assess[AssessConfidenceFn]
    Workflow --> Human[HumanReviewFn\nwaitForTaskToken]
    Human --> Reviews
    Human --> DB
    Human --> SNS
    ReviewApi -->|SendTaskSuccess| Workflow
    Cases --> Policies
    Stream --> Logs
    Cases --> Logs
    API --> Logs
```

The browser calls the REST API with the Cognito ID token in the
`Authorization: Bearer <token>` header, matching the existing
`lib/copilot/copilotApi.ts` implementation.

## 4. Independent stack model

Use the stable, environment-neutral stack naming pattern:

```text
resolve-copilot-{stack-id}
```

Do not add an environment prefix or suffix. The canonical stack names are
`resolve-copilot-identity`, `resolve-copilot-data`, `resolve-copilot-prompt`,
`resolve-copilot-service`, and `resolve-copilot-web`. If isolated deployments
are needed, use separate AWS accounts or regions rather than changing these
stack names.

The proposed manifest is the source of truth for stack order and lifecycle
boundaries:

```yaml
version: 1
name: resolve-copilot
stack_name_pattern: "{name}-{id}"

stacks:
  - id: identity
    template: infra/stacks/identity.yaml
    config: infra/config/identity.yaml
    depends_on: []

  - id: data
    template: infra/stacks/data.yaml
    config: infra/config/data.yaml
    depends_on: []

  - id: prompt
    template: infra/stacks/prompt.yaml
    config: infra/config/prompt.yaml
    depends_on: []

  - id: service
    template: infra/stacks/service.yaml
    config: infra/config/service.yaml
    depends_on: [identity, data, prompt]

  - id: web
    template: infra/stacks/web.yaml
    config: infra/config/web.yaml
    depends_on: [identity, service]

steps:
  - id: seed_fixtures
    handler: seed_fixtures
    after: [data]
    before: [service]

  - id: build_frontend
    handler: build_frontend
    after: [service]
    before: [web]

  - id: publish_frontend
    handler: publish_frontend
    after: [web]

  - id: smoke_test
    handler: smoke_test
    after: [web]
```

The handler names are allow-listed in the repo-local orchestrator. The
manifest must reject unknown handlers, duplicate IDs, missing templates or
configuration files, invalid boundaries, missing dependencies, and dependency
cycles before making any AWS call.

The canonical full-run order is:

```text
identity -> data -> prompt -> seed_fixtures -> service -> build_frontend
         -> web -> publish_frontend -> smoke_test
```

### S3 account-regional namespace

Use the S3 account-regional namespace for every application-owned general
purpose bucket. The CloudFormation shape is:

```yaml
Properties:
  BucketNamePrefix: resolve-copilot-policy
  BucketNamespace: account-regional
```

CloudFormation appends the AWS account ID, Region, and `-an` namespace marker
to the requested prefix. The resulting name is account- and Region-scoped,
not environment-scoped. Do not add `dev`, `test`, or `prod` to the prefix or
to any generated bucket name.

Required bucket prefixes:

| Purpose | Prefix | Namespace |
| --- | --- | --- |
| Policy documents | `resolve-copilot-policy` | `account-regional` |
| Static website | `resolve-copilot-site` | `account-regional` |
| SAM deployment artifacts | `resolve-copilot-artifacts` | `account-regional` |

The target Region must support S3 account-regional namespaces. The deployment
validator should fail with a clear message if it does not; it must not silently
fall back to the shared global namespace.

The application stacks manage the policy and site buckets. The SAM artifact
bucket is a one-time account bootstrap prerequisite, supplied to the
orchestrator as `SAM_ARTIFACT_BUCKET` and passed explicitly to every
`sam deploy` command. For this already-provisioned `NoTurningBack` account, the
deployment uses the existing us-east-1 SAM bucket
`aws-sam-cli-managed-default-samclisourcebucket-6q32q0h5rpa3`; it is not
created or deleted by this change. A fresh account should bootstrap the
`resolve-copilot-artifacts` account-regional bucket before running the plan.
This avoids `--resolve-s3` and keeps artifact handling on one explicit path.

### `identity` stack

Resources:

- `AWS::Cognito::UserPool` with administrator-only user creation;
- `AWS::Cognito::UserPoolClient` with no client secret;
- email/username sign-in settings matching the existing adapter; and
- optional user-pool tags for environment and owner.

Configuration rules:

- Do not create a public Hosted UI registration path.
- Users are created and maintained by an administrator.
- The public app client must support the authentication flow used by
  `cognito-adapter.ts` and refresh tokens.
- The app must continue to treat `NEW_PASSWORD_REQUIRED` as an administrator
  action, because the website intentionally does not implement password
  changes or recovery.

Outputs saved to deployment context:

- `UserPoolId`
- `UserPoolArn`
- `UserPoolClientId`
- `UserPoolRegion`

### `data` stack

Resources:

- `AWS::DynamoDB::Table` for support cases and order context;
- a status/opened-at index for active and historical case lists;
- an order-number index for the new-case lookup;
- a private `AWS::S3::Bucket` for policy documents with
  `BucketNamespace: account-regional` and
  `BucketNamePrefix: resolve-copilot-policy`; and
- encryption, versioning, block-public-access, and retention settings.

The fixture shape is derived from `lib/types.ts` and `lib/mock-data.ts`. The
POC stores the complete synthetic case object in DynamoDB and seeds the
policy excerpts as versionable JSON objects under `policies/` in the
account-regional policy bucket. The streaming Lambda reads those objects and
falls back to the embedded case excerpts if a policy object is temporarily
unavailable.

Outputs saved to deployment context:

- `CasesTableName`
- `CasesTableArn`
- `PolicyBucketName`
- `PolicyBucketArn`
- `ReviewTasksTableName`
- `ReviewTasksTableArn`

The review table is the browser-visible source of truth for human-in-the-loop
state. It uses `reviewId` as its primary key and a `StatusIndex` on
`status`/`requestedAt` so the L2 queue can query pending work without scanning
the cases table. Task tokens and execution identifiers are stored only in this
table and are never returned by the API.

The `seed_fixtures` lifecycle handler loads synthetic data only after the data
stack succeeds. It must be safe to run again and must never delete existing
records as part of a normal retry.

### `prompt` stack

Resources:

- an `AWS::Bedrock::Prompt` resource containing the grounded support-drafting
  template and named variables for case context and the agent question;
- an `AWS::Bedrock::PromptVersion` immutable snapshot used by the POC; and
- an AWS AppConfig application, default environment, hosted configuration
  profile, immediate deployment strategy, and initial deployment.

The AppConfig JSON contains the active `modelId`, the immutable prompt ARN and
version, `maxTokens`, and `temperature`. The stream Lambda reads this config
through the AppConfig Data `StartConfigurationSession` and
`GetLatestConfiguration` APIs, caches it between warm invocations, then
retrieves the selected prompt version with Bedrock Prompt Management before
rendering the two variables. This keeps model selection outside the browser
and allows an operator to switch among IAM-allowlisted models without
rebuilding the frontend.

Outputs saved to deployment context:

- `PromptArn`
- `PromptVersion`
- `PromptVersionArn`
- `AppConfigApplicationId`
- `AppConfigEnvironmentId`
- `AppConfigProfileId`

### `service` stack

This template uses the SAM transform because it contains SAM resources.

Resources:

- `AWS::Serverless::Api` for the REST API;
- a Cognito user-pool authorizer on all protected routes;
- `CopilotStreamFn` for the Bedrock streaming endpoint;
- `CasesApiFn` for normal case reads, order lookup, and status updates;
- `AssessConfidenceFn` for the deterministic seeded ambiguity assessment;
- `HumanReviewFn` for the Step Functions callback task, durable review record,
  case-state update, and SNS notification;
- `ReviewApiFn` for starting workflows, listing pending L2 work, and recording
  decisions; and
- a standard `AWS::Serverless::StateMachine` named
  `resolve-copilot-review-workflow` using the Lambda callback integration;
- an SNS topic for review notifications, with an optional email subscription
  controlled by `ReviewNotificationEmail`;
- least-privilege IAM policies, including AppConfig data-plane reads and
  Bedrock prompt reads;
- Lambda log groups; and
- CloudWatch alarms for Lambda errors, throttles, API 5xx responses, and
  incomplete stream rate.

API routes:

| Method | Path | Function | Behavior |
| --- | --- | --- | --- |
| `POST` | `/copilot/stream` | `CopilotStreamFn` | Streams SSE events to the browser. |
| `GET` | `/cases` | `CasesApiFn` | Lists active or historical cases. |
| `GET` | `/cases/{caseId}` | `CasesApiFn` | Returns case and order context. |
| `PATCH` | `/cases/{caseId}/status` | `CasesApiFn` | Updates the support-case status. |
| `POST` | `/cases/{caseId}/review` | `ReviewApiFn` | Starts the confidence assessment/workflow for a completed draft. |
| `GET` | `/reviews?status=pending` | `ReviewApiFn` | Lists durable pending L2 tasks for the shared review queue. |
| `GET` | `/reviews/{reviewId}` | `ReviewApiFn` | Returns one review without its callback token. |
| `POST` | `/reviews/{reviewId}/decision` | `ReviewApiFn` | Records the L2 decision/note and releases the callback task. |

All review routes use the same Cognito authorizer and API Gateway REST API as
the case workspace. There is no second website or browser-to-SNS connection.
SNS is the out-of-band notification; the browser surfaces the task by polling
the authenticated API and reading the review state persisted in DynamoDB.

### Review workflow IaC contract

The review path is intentionally modeled as durable AWS resources rather than
frontend-only state:

```text
POST /cases/{caseId}/review
  -> Step Functions execution
  -> AssessConfidenceFn
  -> Choice(reviewRequired)
  -> HumanReviewFn.waitForTaskToken
       -> ReviewTasksTable + CasesTable + ReviewNotificationTopic
  -> L2 POST /reviews/{reviewId}/decision
       -> ReviewTasksTable + CasesTable
       -> states:SendTaskSuccess
  -> workflow completes
```

`ReviewTasksTable` stores the callback token privately. `ReviewApiFn` is the
only component allowed to call `states:SendTaskSuccess`; it also uses a
conditional update so two L2 reviewers cannot decide the same task. The case
record stores a token-free review projection so the original agent can see the
decision note. `ReviewNotificationEmail` is optional: when it is empty, SNS
still records/publishes the notification for a future subscriber and the
in-app queue is the live demonstration surface.

The deployment remains manifest-driven and SAM-only. The data stack is built
and deployed before the service stack, so the service receives
`ReviewTasksTableName` through the deployment context. Each stack write runs
`sam build` and then `sam deploy` with the explicit regional artifact bucket;
the repo-local Python orchestrator reads outputs with boto3 and runs the
fixture/frontend lifecycle hooks. No direct CloudFormation write command is
used.

The streaming route is modeled in the SAM `AWS::Serverless::Api` inline
OpenAPI definition with
`x-amazon-apigateway-integration.responseTransferMode: STREAM`. Its Lambda
integration uses the API Gateway REST response-streaming invocation path
(`2021-11-15/.../response-streaming-invocations`). The Lambda handler emits
valid response-stream metadata before the SSE payload and uses the required
delimiter/output format. This OpenAPI form is compatible with the current
SAM CLI; the newer per-event `ResponseTransferMode: RESPONSE_STREAM` syntax
represents the same AWS capability.

The Bedrock adapter uses the selected AppConfig `modelId` with `ConverseStream`
and the versioned Prompt Management template rendered with case context. It
must normalize model content deltas and embedded exception events to the
frontend contract already used by the website:

```text
start -> token* -> done(complete=true)
                    or
start -> token* -> error(complete=false)
```

For `modelStreamErrorException`, classify using `originalStatusCode`:

- retry once with bounded backoff for `429`, `500`, `503`, and selected
  timeout failures;
- do not retry ordinary `400`, `403`, or `404` failures; and
- never resume from a token offset after partial output.

If the Lambda has already sent response bytes, it must send an application-level
`error` SSE event and close the stream. It cannot replace the already-committed
HTTP status with a new HTTP error response.

Required Lambda permissions:

- `bedrock:InvokeModelWithResponseStream` limited to the comma-separated
  allowlist of model or inference-profile ARNs supplied at deployment;
- `bedrock:GetPrompt` limited to the managed prompt and its versions;
- `appconfig:StartConfigurationSession` and
  `appconfig:GetLatestConfiguration` limited to the AppConfig configuration
  resource;
- `dynamodb:GetItem`, `dynamodb:Query`, and `dynamodb:UpdateItem` limited to
  the cases table;
- `s3:GetObject` limited to the policy-document prefix;
- CloudWatch Logs write permissions; and
- no permission to create users or change Cognito configuration at runtime.

API configuration:

- CORS origin is the CloudFront website origin, not `*` in a deployed
  environment;
- allowed headers include `Authorization`, `Content-Type`, and `Accept`;
- response content type for the stream is `text/event-stream`;
- API Gateway caching and response transformations remain disabled for the
  streaming method; and
- throttling and timeout values are explicit parameters.

Outputs saved to deployment context:

- `ApiId`
- `ApiBaseUrl`
- `CopilotStreamFunctionArn`
- `CasesApiFunctionArn`
- `ReviewApiFunctionArn`
- `ReviewWorkflowArn`
- `ReviewNotificationTopicArn`

### `web` stack

Resources:

- private `AWS::S3::Bucket` for the Next.js `out/` directory;
- `BucketNamespace: account-regional` and
  `BucketNamePrefix: resolve-copilot-site` on the site bucket;
- `AWS::CloudFront::OriginAccessControl`;
- `AWS::CloudFront::Distribution` with the S3 origin and OAC;
- a bucket policy granting access only to the CloudFront distribution; and
- optional custom-domain/ACM parameters for a later environment.

The `build_frontend` handler runs after the service stack so it can resolve
these build-time variables:

```text
NEXT_PUBLIC_COGNITO_USER_POOL_ID
NEXT_PUBLIC_COGNITO_CLIENT_ID
NEXT_PUBLIC_COGNITO_REGION
NEXT_PUBLIC_COPILOT_API_URL
NEXT_PUBLIC_DEMO_MODE=false
```

The `publish_frontend` handler uploads only `out/` to the site bucket and
invalidates the CloudFront distribution. It must not upload the repository
root, `.git`, dependency caches, build metadata, credentials, or unrelated
assets.

The website stack should output:

- `SiteBucketName`
- `CloudFrontDistributionId`
- `CloudFrontDomainName`
- `SiteUrl`

## 5. End-to-end case-study plan

This section makes the infrastructure plan traceable to the complete
case-study narrative in [`CASE_STUDY.md`](CASE_STUDY.md). The deployed
system is an e-commerce support-agent copilot, not a generic chat demo.

### Business flow

For the primary demonstration, an agent opens case `case-1842` for Maya
Rodriguez and asks:

```text
What should I tell the customer about the delayed delivery?
```

The end-to-end flow is:

1. The agent signs in with an administrator-provisioned Cognito user.
2. The website loads the case, order, delivery, return, warranty, policy, and
   conversation context from the cases API.
3. The browser sends the case ID, conversation ID, and agent question to
   `POST /copilot/stream` with the Cognito ID token.
4. `CopilotStreamFn` validates the request, loads only the required context,
   constructs a grounded prompt, and opens a Bedrock streaming request.
5. Content deltas are converted into `token` SSE events and displayed as an
   editable draft.
6. The agent can use the draft only after a terminal `done` event confirms
   `complete: true`.
7. If Bedrock fails after content has started, the Lambda emits an application
   `error` event, the UI discards the sendable partial draft, and the agent can
   regenerate the full answer.

The website must never auto-send an AI-generated reply. The human agent owns
the final approval and customer communication.

### L2 human-in-the-loop demonstration

The POC also includes a seeded ambiguous case, `case-1850`, so the escalation
path is deterministic and easy to demonstrate. Daniel Kim says he paid for
expedited delivery, but the case/order facts do not verify the paid service
level. `POL-SHIP-07` allows a refund only when that fact is verified. The
assistant therefore produces a cautious draft, and the confidence workflow
returns:

```json
{
  "reviewRequired": true,
  "confidence": 0.42,
  "riskLevel": "high",
  "reasonCodes": ["MISSING_ELIGIBILITY_FACT", "POLICY_AMBIGUITY"]
}
```

The `0.42` score is a seeded rubric result for the demo, not a claim that a
general-purpose model exposes a calibrated probability. The implementation
keeps `AssessConfidenceFn` as the replacement seam for a later evaluator or
LLM-based confidence rubric. The important behavior is that low confidence is
based on a missing eligibility fact and policy ambiguity, not on a random
failure.

The browser flow is:

1. The agent opens `case-1850` and generates a complete Copilot draft.
2. The browser posts the question and completed response to
   `POST /cases/case-1850/review`.
3. Step Functions invokes `AssessConfidenceFn`. Because the seeded scenario is
   ambiguous, it invokes `HumanReviewFn` with `waitForTaskToken`.
4. `HumanReviewFn` writes a pending review task, updates the case to
   `escalated`, and publishes an SNS message. The task token remains server
   side.
5. The same website shows an `Awaiting L2` badge, a locked customer action,
   the confidence/reason codes, and a link to `/reviews`.
6. The L2 reviewer opens `/reviews` in the same UI, adds an approval or change
   note, and submits the decision. The API writes the note to both the review
   task and the case projection, then calls `SendTaskSuccess` to release the
   Step Functions callback.
7. The original case workspace's SWR revalidation observes the updated case.
   It shows the L2 note and reviewer, and only an approved recommendation can
   unlock the customer-facing action. A rejected recommendation stays
   escalated and asks the agent to regenerate before sending.

The shared UI is intentional for the demonstration: `/cases/[caseId]` is the
agent workspace and `/reviews` is the role-specific queue in the same deployed
site. In a real deployment, different Cognito users/groups can receive
different authorization to the same routes; the POC avoids maintaining two
websites while preserving the cross-user audit behavior. The original agent
does not need to receive the SNS message because the case record and review
record are the durable browser-facing channel.

The UI uses a `stale-while-revalidate` polling pattern (SWR): the case view
polls while this review is starting or pending, and the L2 queue polls pending
tasks every five seconds. This makes the browser responsive immediately while
eventually reflecting the asynchronous SNS/Step Functions workflow.

### Request and prompt contract

The service must accept the request shape already implemented by the website:

```json
{
  "conversationId": "conv-42",
  "caseId": "case-1842",
  "question": "What should I tell the customer about the delayed delivery?"
}
```

The Lambda should reject missing IDs, empty questions, unknown case IDs, and
questions that exceed the configured input limit before opening Bedrock. The
model ID is a deployment parameter and must never be accepted from the
browser.

The prompt builder should keep facts and instructions separate and apply the
following guardrails:

```text
You are a customer-support drafting assistant.
Use only the order facts and policy context below.
Do not promise a refund, replacement, delivery date, or exception unless the
policy supports it.
Write a concise draft for a human agent to review.
Do not address the customer by name unless supplied.

ORDER FACTS:
...

POLICY CONTEXT:
...

AGENT QUESTION:
...
```

The Lambda logs request metadata and retrieval identifiers, not the raw
customer question, full prompt, or generated reply.

### Client-facing SSE contract

The Lambda must hide Bedrock-specific event shapes from the browser. The
browser consumes the same contract used by `lib/copilot/sse.ts` and
`lib/copilot/types.ts`:

```text
event: start
data: {"requestId":"req-123"}

event: token
data: {"text":"I found the order"}

event: done
data: {"complete":true,"requestId":"req-123"}

```

For an interruption after partial output:

```text
event: token
data: {"text":"The replacement is eligible for"}

event: error
data: {"code":"MODEL_STREAM_INTERRUPTED","retryable":true,"complete":false,"requestId":"req-123"}
```

Rules:

- `done` with `complete: true` is the only event that makes a draft sendable.
- `error` always has `complete: false`.
- The client must keep a request ID for support diagnostics.
- A fresh retry clears the prior partial draft; the system never resumes from a
  token offset.
- If the connection closes without `done`, the response is incomplete even if
  the text looks grammatically finished.

### Stream-processing state machine

The implementation should make the transition explicit:

```text
validate request
  -> load case and policy context
  -> open Bedrock stream
  -> emit start

content delta/chunk      -> emit token; increment chunk count
normal completion        -> emit done(complete=true); mark complete
model stream error       -> inspect originalStatusCode
other exception event    -> classify by status/type
connection close        -> mark incomplete

retryable error:
  no client bytes yet     -> bounded full retry before opening a response
  bytes already sent     -> emit error; close; client starts a new attempt

non-retryable error:
  emit error; close; do not retry
```

### Failure policy

`modelStreamErrorException` has its own stream-level type, but the retry
decision is based on `originalStatusCode` when present.

| Condition | Retry? | User-visible behavior | Telemetry |
| --- | --- | --- | --- |
| Validation or malformed request (`400`) | No | Corrective error; preserve the question for editing. | `validation`, status `400` |
| Access denied or missing model (`403`/`404`) | No | Generic configuration/permission message; do not retry on every request. | `permission`, status |
| Throttling (`429`) | Once, bounded | Retry with jitter; then show “Regenerate.” | `throttled`, retry count |
| Internal/service failure (`500`/`503`) | Once, bounded | Retry the complete generation; then show “Regenerate.” | `retryable`, original status |
| Model timeout (`408`) | If deadline permits | Retry once or show timeout fallback. | `timeout`, duration |
| Stream closes unexpectedly | No resume | Mark draft incomplete and offer a full retry. | `stream_incomplete` |

Before the first response byte, the service may return a normal HTTP `4xx` or
`5xx`. After bytes have been sent, HTTP status is committed; only an
application-level SSE error can communicate the interruption.

### Deterministic failure injection

The POC must test the hard failure path without deliberately exhausting
Bedrock quotas or waiting for a real outage. Add a failure-injection adapter
that is disabled in deployed environments unless explicitly enabled:

```text
FAIL_AFTER_CHUNKS=3
FAILURE_STATUS=500
```

Supported demo modes:

- fail before the first chunk;
- fail after a selected number of chunks with `400`, `429`, `500`, or `503`;
- close the stream without a terminal event; and
- simulate a client disconnect.

The injected event must pass through the same classifier and UI contract as a
real Bedrock stream error. It must not create a separate test-only error path.

### Demonstration sequence

The deployed POC should support this scripted walkthrough:

1. Sign in with an administrator-provisioned Cognito user.
2. Open case `case-1842` and show the order/policy context.
3. Generate a normal answer and show text arriving token by token.
4. Inject a `500` after three chunks; show the partial draft becoming
   non-sendable and a full retry being offered.
5. Inject a `429`; show bounded backoff and a maximum retry count.
6. Inject a `400`; show no automatic retry and a corrective message.
7. Close the client connection during generation; verify that no complete
   response is recorded.
8. Correlate the UI request ID with Lambda logs, retry count, chunk count,
   time-to-first-token, and final outcome.

### Full case-study acceptance criteria

The case study is complete when all of the following are true:

- a normal question streams through API Gateway, Lambda, and Bedrock;
- the browser renders tokens progressively;
- no partial response can be marked or sent as complete;
- `originalStatusCode` drives retry classification;
- `429`, `500`, and `503` receive bounded full retries;
- ordinary `400`, `403`, and `404` failures do not receive automatic retries;
- a retry never duplicates the discarded partial text;
- a missing terminal event marks the draft incomplete;
- the failure-injection controls reproduce each state deterministically;
- `case-1850` produces a deterministic low-confidence (`0.42`) assessment and
  creates exactly one pending L2 task;
- SNS notification publication and browser queue visibility are both observed;
- the L2 reviewer can approve or reject with a note in the same website;
- the original case view shows the L2 decision/note after revalidation;
- pending review blocks customer-facing actions, approval unlocks them, and
  rejection requires a regenerated draft; and
- CloudWatch records request ID, case ID, chunk count, time to first token,
  completion state, error type, original status, and retry count; and
- the agent can always discard the draft and continue manually.

### Security, privacy, and cost guardrails

- Use only synthetic customer, order, and policy records in the POC.
- Use a public Cognito app client without a client secret; do not put AWS
  credentials in the browser.
- Keep the model ID, region, retry budget, and failure-injection flag in
  deployment configuration rather than request data. The active model is
  selected by AppConfig, not by the browser request.
- Limit Lambda permissions to the AppConfig configuration, managed prompt,
  allowlisted Bedrock targets, cases table, review-task table, review workflow,
  notification topic, policy prefix, and CloudWatch Logs.
- Never return Step Functions task tokens, execution internals, or AWS
  credentials to the browser; the review API is the only callback boundary.
- Keep the frontend bucket private behind CloudFront Origin Access Control.
- Redact generated text and prompt contents from ordinary logs.
- Add alarms for incomplete-stream rate, Lambda errors, throttles, API 5xx
  responses, and unusual Bedrock spend.
- Add an AWS Budgets alert before load testing and use synthetic failures for
  most resilience tests.

### Production follow-on boundary

The POC deliberately uses synthetic case data and simple policy retrieval.
Production work after the POC would include authenticated tenant/case access,
governed policy retrieval, prompt/version tracking, content safety controls,
evaluation datasets, audit records, human feedback, durable storage of only
agent-approved messages, and load testing across the selected model and
region.

## 6. Repository deployment layout

This plan file is kept at the workspace root. The implementation contains the
following repository-owned structure under the `resolve-copilot` website
directory:

```text
resolve-copilot/
├── README.md
├── infra/
│   ├── manifest.yaml
│   ├── config/
│   │   ├── identity.yaml
│   │   ├── data.yaml
│   │   ├── prompt.yaml
│   │   ├── service.yaml
│   │   └── web.yaml
│   ├── stacks/
│   │   ├── identity.yaml
│   │   ├── data.yaml
│   │   ├── prompt.yaml
│   │   ├── service.yaml
│   │   └── web.yaml
│   ├── fixtures/
│   │   ├── cases.json
│   │   └── policies.json
│   └── src/
│       ├── copilot-stream/
│       ├── cases-api/
│       ├── assess-confidence/
│       ├── human-review/
│       └── review-api/
├── cloudformation/
│   ├── manifest.py
│   ├── deploy.py
│   ├── sam_deploy.py
│   ├── orchestrate.py
│   ├── validate.py
│   └── scripts/
├── deploy-all.sh
└── tests/
    ├── test_manifest.py
    ├── test_context.py
    └── test_sam_adapter.py
```

The Python deployment modules belong in the repository and must run without
the skill package installed. Their responsibilities are:

- `manifest.py`: parse and validate stack IDs, paths, dependencies, and
  lifecycle placement;
- `deploy.py`: resolve parameters, calculate targeted plans, hydrate
  predecessor outputs, and save context;
- `sam_deploy.py`: the only stack-write adapter; run `sam build`, verify the
  built template, run `sam deploy`, then read outputs;
- `orchestrate.py`: execute only allow-listed lifecycle handlers and deploy in
  stable topological order; and
- `validate.py`: validate template/configuration contracts and optional
  `cfn-lint` results.

## 7. Deployment and context behavior

Use the explicitly supplied account-regional artifact bucket for every SAM
deployment. Set `SAM_ARTIFACT_BUCKET` to the full bucket name returned by the
account bootstrap and pass `--s3-bucket "$SAM_ARTIFACT_BUCKET"` to each
`sam deploy`. Do not use `--resolve-s3`, because it lets the SAM CLI create a
managed bucket whose namespace is not controlled by this plan.

Use a deterministic, environment-free artifact prefix such as
`resolve-copilot/<stack-id>`. Reject simultaneous use of `--s3-bucket` and
`--resolve-s3`.

For each stack, the adapter performs:

```text
validate manifest and stack
  -> hydrate transitive predecessor outputs
  -> resolve configuration
  -> sam build --template-file <original>
       --build-dir .aws-sam/build/<stack-id>
       --cache-dir .aws-sam/cache --cached
  -> verify .aws-sam/build/<stack-id>/template.yaml
  -> sam deploy --template-file <built-template>
       --stack-name resolve-copilot-<stack-id>
       --s3-bucket "$SAM_ARTIFACT_BUCKET"
       --s3-prefix "resolve-copilot/<stack-id>"
  -> read CloudFormation outputs
  -> save CF_OUT_<OutputKey> in deployment context
```

Configuration precedence:

1. explicit command-line/deployment overrides;
2. predecessor outputs already in deployment context;
3. process environment variables; and
4. declared defaults.

An unresolved value must fail a real deployment. Plan-only output may retain
placeholders so the operator can see what remains to be supplied.

Targeted deployment must remain supported:

- `--stack web` deploys the web stack after hydrating identity and service
  outputs;
- `--stack prompt` updates the AppConfig model/prompt deployment without
  rebuilding the website;
- `--from service` deploys service and all downstream stacks; and
- the context file is only a retry cache. CloudFormation outputs are the
  recovery source of truth when context is missing or stale.

## 8. Verification plan

Before any AWS mutation:

1. Validate the manifest, dependency graph, configuration keys, and template
   paths.
2. Run focused Python tests for stable topological ordering, cycle detection,
   lifecycle allow-listing, parameter precedence, context hydration, and
   SAM-only subprocess construction.
3. Run the SAM-only checker:

   ```text
   python /Users/karlthomas/.codex/skills/aws-sam-deployment/scripts/check_sam_only.py \
     --repo-root "/Users/karlthomas/llm-aws-streaming-demo/resolve-copilot"
   ```

4. Run `sam validate` and non-mutating `sam build` checks for every template
   where the local SAM CLI supports the template.
5. Run the frontend install/build/lint checks with the repository's pinned
   package manager.
6. Run local integration tests against a mock Bedrock/AppConfig/Prompt
   Management adapter for:
   - normal completion;
   - a `500` error after several tokens;
   - a `429` error after several tokens;
   - a non-retryable `400` error;
   - a failure before the first token; and
   - client disconnect during generation.
7. Deploy only after explicit approval, then run the post-deploy smoke test
   against the CloudFront URL and API Gateway URL.

Acceptance criteria:

- a provisioned Cognito user can sign in, while no registration or password
  reset UI exists;
- the static website loads through CloudFront;
- protected API calls reject missing or invalid bearer tokens;
- the API streams token events through API Gateway and Lambda;
- an error after partial output produces an incomplete state and never enables
  “Send to customer”;
- retries create a fresh generation without duplicated text; and
- deployment can be targeted or retried without depending solely on a local
  context file.

## 9. Risks and decisions

### Static export and dynamic case routes

The current `/cases/[caseId]` route is dynamic. The POC must either generate
the three demo case paths during `next build` or move case selection into a
client-side route before using S3/CloudFront static hosting. Arbitrary runtime
case IDs require a later SSR/runtime hosting decision.

### Streaming API configuration

The streaming method must remain an API Gateway REST API method with response
streaming enabled. The implementation uses
`responseTransferMode: STREAM` in the OpenAPI integration. An HTTP API or
buffered Lambda proxy integration would not demonstrate the behavior in this
POC.

### Frontend build-time configuration

Next.js embeds `NEXT_PUBLIC_*` values during the build. A change to Cognito,
API Gateway, or the CloudFront origin requires rebuilding and republishing the
frontend; it does not require rebuilding the Lambda package.

### Synthetic data and privacy

The current data is synthetic. Do not load real customer records into the POC.
Logs must contain request IDs, case IDs, status classifications, and latency,
but not full prompts, generated replies, or customer PII.

### Captured website assets

The website source is the actual `resolve-copilot` Next.js application, not a
captured third-party player bundle. Only the built `out/` directory is
published. This avoids deploying development files, dependency caches, or
unrelated third-party assets.

## 10. Implementation milestones

1. Add the `infra/` manifest, configuration files, template skeletons, and
   repo-local Python deployment modules. **Complete.**
2. Implement the identity, data, Prompt Management, and AppConfig templates,
   then add idempotent fixture seeding. **Complete.**
3. Implement the two Lambda handlers and the service template, including the
   Cognito authorizer and OpenAPI response-streaming API integration.
   **Complete.**
4. Update the Next.js static-export configuration and replace mock case/API
   adapters behind the existing interfaces. **Complete.**
5. Implement frontend build/publish/smoke-test lifecycle handlers.
   **Complete.**
6. Run all plan-time validation and local stream failure tests.
7. Review the generated change set and deploy the selected account/region only
   after explicit approval.

## AWS references

- [AWS SAM `Api` event and `ResponseTransferMode`](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-property-function-api.html)
- [API Gateway response streaming](https://docs.aws.amazon.com/apigateway/latest/developerguide/response-transfer-mode.html)
- [Lambda proxy integration with response streaming](https://docs.aws.amazon.com/apigateway/latest/developerguide/response-transfer-mode-lambda.html)
- [Amazon Bedrock `ConverseStream`](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ConverseStream.html)
- [Amazon Bedrock Prompt Management](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-management-deploy.html)
- [`AWS::Bedrock::Prompt` and `AWS::Bedrock::PromptVersion`](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-bedrock-promptversion.html)
- [AWS AppConfig data-plane retrieval](https://docs.aws.amazon.com/appconfig/latest/userguide/about-data-plane.html)
- [`AWS::AppConfig::HostedConfigurationVersion`](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-appconfig-hostedconfigurationversion.html)
- [Amazon Bedrock streaming event shape](https://docs.aws.amazon.com/boto3/latest/reference/services/bedrock-runtime/client/invoke_model_with_response_stream.html)
- [S3 account-regional namespaces](https://docs.aws.amazon.com/AmazonS3/latest/userguide/gpbucketnamespaces.html)
- [`AWS::S3::Bucket` `BucketNamespace` and `BucketNamePrefix`](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-s3-bucket.html)

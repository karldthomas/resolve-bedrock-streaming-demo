# Resolve Copilot

Resolve Copilot is a serverless customer-support assistant for an online
retailer. It demonstrates how to stream a grounded Amazon Bedrock response
through API Gateway and Lambda to a browser, while keeping a human support
agent responsible for the final answer.

The application uses synthetic customer, order, delivery, return, warranty,
and policy data. It is a proof of concept for response streaming, prompt
management, runtime model selection, and interrupted-stream handling on AWS.

## The business case

Support agents answer questions about late deliveries, returns, refunds, and
warranty coverage. The answer usually depends on several records at once:

- the customer's conversation;
- the order and delivery state;
- return and warranty terms; and
- the policy that governs the requested action.

Reading those facts manually slows the response and makes it easy to promise
something the policy does not allow. The copilot brings the relevant context
together and drafts an answer while the agent is still looking at the case.

The demonstration uses cases such as order `1842`, where a customer asks about
a two-day delivery delay and whether a refund is available. The model must
separate what the agent needs to know from what the customer should receive.

## What is a copilot?

A copilot is a human-in-the-loop AI assistant. It helps a person perform a
task, but the person reviews and owns the outcome.

In this project, the copilot:

1. reads the selected case and its policy context;
2. answers the support agent's question;
3. explains the decision using the available facts and policy;
4. drafts a customer-facing reply; and
5. streams those results into the workspace as they are generated.

The interface deliberately separates the response into three fields:

| Field           | Audience        | Purpose                                          |
| --------------- | --------------- | ------------------------------------------------ |
| Agent decision  | Support agent   | The recommended action or answer.                |
| Agent rationale | Support agent   | The concise fact- and policy-based explanation.  |
| Customer reply  | Customer-facing | An editable draft the agent can review and send. |

The copilot does not independently approve a refund, change an order, or send
a message. The agent remains responsible for the final action.

## What this tutorial demonstrates

This walkthrough follows one request from the browser to Amazon Bedrock and
back:

- API Gateway REST response streaming with `responseTransferMode: STREAM`;
- Lambda response streaming with `awslambda.streamifyResponse`;
- Amazon Bedrock `ConverseStream` events;
- server-sent events (SSE) as the browser-facing contract;
- tagged model sections routed into typed response fields;
- Amazon Bedrock Prompt Management for a versioned prompt;
- AWS AppConfig for selecting the active model and prompt version;
- DynamoDB and S3 for synthetic case and policy context;
- Cognito sign-in for administrator-provisioned support agents; and
- bounded retry and incomplete-response handling when a stream fails.

The deployed infrastructure is modeled as five SAM-managed stacks. The
implementation is in [`resolve-copilot`](resolve-copilot); this root README is the
tutorial entry point.

## Architecture

```mermaid
flowchart LR
    Agent[Support agent browser]
    Site[CloudFront and private S3 site]
    Cognito[Amazon Cognito\nadmin-provisioned users]
    Api[API Gateway REST API\nresponseTransferMode STREAM]
    Stream[Copilot stream Lambda\nstreamifyResponse]
    Cases[(DynamoDB\nsynthetic cases)]
    Policies[(Private S3\npolicy documents)]
    Config[AWS AppConfig\nactive model selection]
    Prompt[Bedrock Prompt Management\nimmutable prompt version]
    Bedrock[Amazon Bedrock\nConverseStream]

    Agent --> Site
    Agent -->|sign in| Cognito
    Agent -->|POST /copilot/stream\nBearer ID token| Api
    Api -->|streaming Lambda integration| Stream
    Stream -->|GetItem| Cases
    Stream -->|GetObject| Policies
    Stream -->|GetLatestConfiguration| Config
    Stream -->|GetPrompt| Prompt
    Config --> Stream
    Prompt --> Stream
    Stream -->|ConverseStream| Bedrock
    Bedrock -->|content deltas and terminal events| Stream
    Stream -->|text/event-stream| Api
    Api --> Agent
```

The request body is ordinary JSON. The response is the streaming part:

```json
{
  "conversationId": "conv-42",
  "caseId": "case-1842",
  "question": "What should I tell the customer about the delayed delivery?"
}
```

Lambda reads the runtime configuration,
loads the managed prompt, retrieves the case context, and invokes the model
selected by AppConfig.

## See the application

### 1. Sign in with an administrator-provisioned account

The website has a sign-in screen backed by Amazon Cognito. There is no public
registration or password-reset flow; user lifecycle management remains an
administrator responsibility.

![Resolve Copilot sign-in](images/sign-in.png)

### 2. Choose an active case

The active-case view lists synthetic support cases assigned to the agent.

![Resolve Copilot active cases](images/active-cases.png)

### 3. Look up a case by order number

The new-case view opens a workspace for one of the seeded order numbers.

![Resolve Copilot new case lookup](images/new-case-lookup.png)

### 4. Ask the copilot and watch the response stream

The case workspace contains the customer conversation and the order, delivery,
return, warranty, and policy context. The copilot response appears in three
separate fields as tokens arrive.

![Resolve Copilot case workspace with streaming response fields](images/case-workspace-streaming.png)

The decision and rationale are agent-only fields. The customer reply is the
editable draft. The final customer action remains behind a complete response
state.

### 5. Review resolved cases

History is read-only in the POC and shows recently resolved synthetic cases.

![Resolve Copilot case history](images/case-history.png)

### 6. Inspect the configured environment

The settings view makes the authentication provider and streaming endpoint
visible to the signed-in agent.

![Resolve Copilot settings and environment](images/settings-environment.png)

## How response streaming works

There are three streaming boundaries in this POC:

1. **Bedrock model stream.** `ConverseStream` produces content deltas and
   terminal or exception events.
2. **Lambda and API Gateway response stream.** Lambda converts those events to
   SSE and writes them through the REST API integration configured with
   `responseTransferMode: STREAM`.
3. **Browser stream.** The browser reads the response body, parses SSE message
   boundaries, and updates React state without waiting for the full response.

### The model-to-browser contract

The managed prompt asks Bedrock to emit three tagged sections:

```text
[AGENT_DECISION]
...
[/AGENT_DECISION]
[AGENT_RATIONALE]
...
[/AGENT_RATIONALE]
[CUSTOMER_REPLY]
...
[/CUSTOMER_REPLY]
```

Lambda buffers only enough text to recognize those markers. It removes the
markers and emits typed token events:

```text
event: start
data: {"requestId":"req-123"}

event: token
data: {"field":"agentDecision","text":"A refund is not supported"}

event: token
data: {"field":"agentRationale","text":"The delay is under five business days"}

event: token
data: {"field":"customerReply","text":"I understand your concern..."}

event: done
data: {"complete":true,"requestId":"req-123"}
```

This contract keeps model-specific event shapes out of the browser and lets
the UI update the correct field as soon as that field's content is available.
If a legacy or untagged response is received, the client parser keeps a
fallback path that treats the output as one response and parses known labels.

## Follow one request through the code

### 1. Validate and load context

[`infra/src/copilot-stream/index.mjs`](resolve-copilot/infra/src/copilot-stream/index.mjs)
validates `caseId`, `conversationId`, and `question`. It then reads the case
from DynamoDB and loads the referenced policy objects from the private S3
bucket. If a policy object is temporarily unavailable, the implementation can
fall back to the policy excerpt embedded in the synthetic case.

The prompt context includes only the selected case:

```text
case facts
customer conversation
order and delivery details
return and warranty rules
policy excerpts
agent question
```

### 2. Select the prompt and model at runtime

[`infra/stacks/prompt.yaml`](resolve-copilot/infra/stacks/prompt.yaml) creates:

- an Amazon Bedrock Prompt Management text prompt with `case_context` and
  `agent_question` variables;
- an immutable prompt version; and
- an AWS AppConfig hosted configuration containing `modelId`, the prompt ARN
  and version, `maxTokens`, and `temperature`.

Lambda calls AppConfig Data to retrieve the active configuration and Bedrock
Prompt Management to retrieve the selected prompt version. The browser cannot
override either value. The service IAM policy limits model invocation to the
ARNs supplied in `BEDROCK_RESOURCE_ARNS`.

### 3. Start Bedrock before committing the HTTP response

The Lambda first attempts to obtain model content. This gives it a chance to
return a normal HTTP error when validation, permissions, throttling, or model
availability fail before any response bytes have been sent.

After the first content delta is available, Lambda writes response metadata and
starts the SSE stream. At that point the HTTP status is already committed. A
later model error must therefore be represented as an SSE `error` event rather
than as a new HTTP 500 response.

### 4. Route tagged sections into fields

`createResponseRouter()` in the streaming Lambda handles tags split across
Bedrock chunks, strips the tags, and emits `{ field, text }` objects. It does
not wait for the complete model response before forwarding usable text.

The client path is:

| Layer        | File                                                                                               | Responsibility                                           |
| ------------ | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| HTTP client  | [`lib/copilot/copilotApi.ts`](resolve-copilot/lib/copilot/copilotApi.ts)                           | Authenticated `POST` and response-status handling.       |
| SSE parser   | [`lib/copilot/sse.ts`](resolve-copilot/lib/copilot/sse.ts)                                         | Turns byte chunks into discrete SSE messages.            |
| Stream hook  | [`hooks/use-copilot-stream.ts`](resolve-copilot/hooks/use-copilot-stream.ts)                       | Appends typed token events to the three response fields. |
| Workspace UI | [`components/workspace/copilot-panel.tsx`](resolve-copilot/components/workspace/copilot-panel.tsx) | Renders the fields and gates copy/edit/send actions.     |

The hook marks a response complete only after `done` arrives with
`complete: true`. A partial response is marked interrupted and cannot be used
as a final customer reply.

## Failure handling

Streaming changes how errors must be handled:

| Failure point                  | Client behavior                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------ |
| Before response bytes          | Lambda returns a normal `4xx` or `5xx`; the client classifies it and may retry.                  |
| After token events             | Lambda emits an SSE `error` event with `complete: false`; the client marks the draft incomplete. |
| Connection closes unexpectedly | The client treats the response as incomplete and offers regeneration.                            |
| Retry                          | A new full generation starts; the client never resumes from a token offset.                      |

The server retries a bounded number of pre-stream model failures. The client
also has a bounded retry budget for retryable failures. This prevents duplicate
customer-facing text and keeps throttling or service failures from producing an
unbounded retry loop.

## Human-in-the-loop

Human-in-the-loop (HITL) means that the model can prepare a recommendation, but
a person must review the recommendation before a customer-facing action is
allowed. In this POC, the agent reviews the streamed draft, while an L2 reviewer
handles recommendations that the confidence workflow marks as ambiguous or
high risk.

The demo uses `case-1850` to make this path deterministic. Its missing paid
shipping-service fact causes `AssessConfidenceFn` to return
`reviewRequired: true`, confidence `0.42`, and the reason codes
`MISSING_ELIGIBILITY_FACT` and `POLICY_AMBIGUITY`. Other seeded cases normally
pass the confidence check and go directly to the completed state.

```mermaid
flowchart TD
    A["Agent generates a complete Copilot draft"] --> B["Review API starts the confidence workflow"]
    B --> C["AssessConfidenceFn"]
    C --> D{"Review required?"}
    D -->|No| E["Workflow completes"]
    D -->|Yes| F["Create a pending L2 review"]
    F --> G["Case is escalated and customer action is locked"]
    G --> H["L2 reviewer opens the review queue"]
    H --> I{"L2 decision"}
    I -->|Approve| J["Case reopens and customer action unlocks"]
    I -->|Request changes| K["Case stays escalated and agent regenerates"]
    L["Demo: case-1850<br/>confidence 0.42<br/>missing eligibility fact"] -.-> C
```

The task-token lifecycle is separate from the business decision:

```mermaid
flowchart LR
    A["Step Functions waits<br/>with waitForTaskToken"] -->|private token| B["HumanReviewFn"]
    B --> C["ReviewTasksTable<br/>stores task and token"]
    C --> D["Review API returns<br/>token-free queue data"]
    D --> E["L2 reviewer submits a decision"]
    E --> F["ReviewApiFn reads the stored token"]
    F -->|SendTaskSuccess with stored token| A
    A --> G["State machine resumes"]
```

The task token is a private callback capability created by Step Functions for
the `waitForTaskToken` task. `HumanReviewFn` receives it and stores it with the
pending review record, but the browser receives only the review ID, status,
confidence, reason codes, and draft. When the L2 reviewer submits a decision,
`ReviewApiFn` uses the stored token with `SendTaskSuccess`, which releases the
paused state-machine execution. The callback token is never sent to the
browser.

To run the demonstration, open `case-1850`, generate a complete Copilot draft,
and then open the **L2 reviews** queue. The completed draft automatically calls
`POST /cases/{caseId}/review`; there is no separate HITL trigger button. The
L2 reviewer can approve the recommendation or request changes. Approval marks
the case open and unlocks the customer action; a rejection keeps the case
escalated and asks the agent to regenerate the draft. The browser reads the
durable review state through the authenticated API and does not connect to SNS
directly.

## Prerequisites

- Node.js 22;
- pnpm 12.3.4 or a compatible pnpm 12 release;
- Python 3.12 or later for deployment tooling; and
- AWS SAM CLI 1.174.1 or newer for the AWS deployment path.

## Deploy the AWS POC

The deployment is defined by the SAM manifest at
[`resolve-copilot/infra/manifest.yaml`](resolve-copilot/infra/manifest.yaml) and is
run by the deployment orchestrator in this repository. It deploys these environment-neutral
stacks in dependency order:

```text
resolve-copilot-identity
resolve-copilot-data
resolve-copilot-prompt
resolve-copilot-service
resolve-copilot-web
```

The policy and website buckets use S3's account-regional namespace. The SAM
artifact bucket is supplied explicitly; the deployment does not use
`--resolve-s3`.

Before deploying, make sure the account has Bedrock access to the selected
model and that an account-regional SAM artifact bucket already exists.

> **Required deployment inputs:** edit the configuration block at the top of
> [`resolve-copilot/deploy-all.sh`](resolve-copilot/deploy-all.sh) before running it,
> or override the same four variables in the environment. These are
> placeholders and must be set for your account. `ALLOWED_ORIGIN` must be the
> exact origin of the browser calling the API. Use the CloudFront HTTPS URL for
> the deployed website.

```bash
cd resolve-copilot

export AWS_PROFILE=your-aws-profile
export AWS_REGION=us-east-1

./deploy-all.sh --plan
./deploy-all.sh --region "$AWS_REGION"
```

If the CloudFront URL changes, replace `ALLOWED_ORIGIN` in `deploy-all.sh`
with the final HTTPS origin and deploy the service stack again:

```bash
./deploy-all.sh --stack service --region "$AWS_REGION"
```

The orchestrator runs `sam build` and `sam deploy` for each stack, seeds the
synthetic fixtures, builds the Next.js export, publishes it to the private S3
site bucket, invalidates CloudFront, and runs a smoke test. See the
[implementation README](resolve-copilot/README.md) for the complete deployment
parameter and stack-contract reference.

## Test an interrupted stream

For an AWS test, the service configuration supports deterministic failure
injection. Redeploy the service with values equivalent to:

```text
ENABLE_FAILURE_INJECTION=true
FAILURE_AFTER_CHUNKS=3
FAILURE_STATUS=500
```

Use this only for a controlled demonstration. The normal deployment keeps
failure injection disabled.

## Security and operational boundaries

- All demonstration customer and order data is synthetic.
- Cognito users are administrator-provisioned; the public app has no
  registration or recovery flow.
- The browser sends an ID token, never AWS credentials.
- API Gateway protects the cases and streaming routes with a Cognito user-pool
  authorizer.
- Lambda chooses the model from AppConfig and uses an IAM allowlist for model
  resources; the browser cannot supply a model ID.
- Policy and website buckets are private, encrypted, versioned, and blocked
  from public access.
- The UI keeps agent-only decision and rationale separate from the editable
  customer reply.
- A partial or interrupted stream is never treated as a complete draft.
- The POC does not provide a real outbound customer-messaging integration.

## Implementation map

| Concern                             | Start here                                                                                                                                               |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SAM stack graph and lifecycle hooks | [`infra/manifest.yaml`](resolve-copilot/infra/manifest.yaml), [`cloudformation/orchestrate.py`](resolve-copilot/cloudformation/orchestrate.py)           |
| Cognito identity                    | [`infra/stacks/identity.yaml`](resolve-copilot/infra/stacks/identity.yaml), [`lib/auth/cognito-adapter.ts`](resolve-copilot/lib/auth/cognito-adapter.ts) |
| Synthetic cases and policies        | [`infra/fixtures/cases.json`](resolve-copilot/infra/fixtures/cases.json), [`infra/fixtures/policies.json`](resolve-copilot/infra/fixtures/policies.json) |
| Prompt and model selection          | [`infra/stacks/prompt.yaml`](resolve-copilot/infra/stacks/prompt.yaml), [`infra/config/prompt.yaml`](resolve-copilot/infra/config/prompt.yaml)           |
| API Gateway response streaming      | [`infra/stacks/service.yaml`](resolve-copilot/infra/stacks/service.yaml)                                                                                 |
| Bedrock stream adapter              | [`infra/src/copilot-stream/index.mjs`](resolve-copilot/infra/src/copilot-stream/index.mjs)                                                               |
| Browser SSE parsing                 | [`lib/copilot/sse.ts`](resolve-copilot/lib/copilot/sse.ts), [`lib/copilot/copilotApi.ts`](resolve-copilot/lib/copilot/copilotApi.ts)                     |
| Three-field response state          | [`hooks/use-copilot-stream.ts`](resolve-copilot/hooks/use-copilot-stream.ts), [`lib/copilot/response.ts`](resolve-copilot/lib/copilot/response.ts)       |
| Response UI                         | [`components/workspace/copilot-panel.tsx`](resolve-copilot/components/workspace/copilot-panel.tsx)                                                       |
| Static website hosting              | [`infra/stacks/web.yaml`](resolve-copilot/infra/stacks/web.yaml)                                                                                         |

## Further reading

- [`CASE_STUDY.md`](CASE_STUDY.md) — business requirements, event contract,
  failure policy, and acceptance criteria.
- [`DEPLOYMENT_PLAN.md`](DEPLOYMENT_PLAN.md) — the original SAM deployment
  model and stack boundaries.
- [`resolve-copilot/SYNTHETIC_DATA.md`](resolve-copilot/SYNTHETIC_DATA.md) — the
  synthetic cases and policy records used by the POC.
- [`v0_prompt.md`](v0_prompt.md) — the UI-generation prompt used to shape the
  website.

## AWS references

- [API Gateway response transfer mode](https://docs.aws.amazon.com/apigateway/latest/developerguide/response-transfer-mode.html)
- [Lambda response streaming](https://docs.aws.amazon.com/apigateway/latest/developerguide/response-transfer-mode-lambda.html)
- [Amazon Bedrock `ConverseStream`](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ConverseStream.html)
- [Amazon Bedrock Prompt Management](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-management-deploy.html)
- [AWS AppConfig data plane](https://docs.aws.amazon.com/appconfig/latest/userguide/about-data-plane.html)
- [Amazon Cognito](https://docs.aws.amazon.com/cognito/latest/developerguide/what-is-amazon-cognito.html)

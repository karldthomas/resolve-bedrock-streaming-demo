# Resolve Copilot

Internal agent-assist console for e-commerce support agents. The repository
contains the website plus a complete AWS POC backend for **API Gateway +
Lambda + Amazon Bedrock**. Mock auth, mock case data, and a mock SSE stream
remain available for local UI work when the AWS variables are absent.

## Authentication (Amazon Cognito, sign-in only)

Set these variables to use Cognito (users are provisioned by an administrator; there is no sign-up or password reset):

| Variable | Description |
| --- | --- |
| `NEXT_PUBLIC_COGNITO_USER_POOL_ID` | User pool ID, e.g. `us-east-1_AbC123` |
| `NEXT_PUBLIC_COGNITO_CLIENT_ID` | App client ID (public client, no secret, `USER_PASSWORD_AUTH` enabled) |
| `NEXT_PUBLIC_COGNITO_REGION` | AWS region, e.g. `us-east-1` |

If any are missing, the app runs in a clearly labelled **mock-auth mode**:
any email with the password `resolve-demo` signs in. The UI only talks to the
`AuthAdapter` interface in `lib/auth/`, so `cognito-adapter.ts` and
`mock-adapter.ts` are interchangeable. No AWS credentials are ever used in
the browser — only the Cognito ID token, sent as
`Authorization: Bearer <token>`.

## Streaming: mock vs real

`hooks/use-copilot-stream.ts` consumes the SSE contract (`start`, `token`, `done`, `error`) through `lib/copilot/copilotApi.ts`.

- **Mock (default):** used when `NEXT_PUBLIC_COPILOT_API_URL` is unset. `lib/copilot/mock-stream.ts` produces a byte-identical SSE response, so the same parser runs either way.
- **Real:** set `NEXT_PUBLIC_COPILOT_API_URL` (e.g. `https://abc.execute-api.us-east-1.amazonaws.com/prod`). The adapter calls `POST {URL}/copilot/stream` with `{ conversationId, caseId, question }`.

Drafts can only be used or sent after `done` arrives with `complete: true`.
Partial drafts are marked incomplete; a retry always discards them and starts
a fresh generation (no token-level resume).

## AWS POC deployment

The SAM deployment model is defined in the workspace-level
[`DEPLOYMENT_PLAN.md`](../DEPLOYMENT_PLAN.md). This project contains the
manifest-driven implementation under `infra/` and `cloudformation/`.

The deployment creates five environment-neutral stacks:

```text
resolve-copilot-identity
resolve-copilot-data
resolve-copilot-prompt
resolve-copilot-service
resolve-copilot-web
```

There is intentionally no environment prefix or suffix. The identity stack
uses administrator-provisioned Cognito users only; the website has no
registration or password-reset flow.

### Prerequisites

- AWS SAM CLI 1.174.1 or newer
- Python 3.12+ with `boto3`, `PyYAML`, `pytest`, and `cfn-lint` installed from
  `requirements-deploy.txt`
- Node.js 22 and Corepack/pnpm for the Next.js static export
- An AWS account/Region with Bedrock model access enabled
- A pre-created SAM artifact bucket using S3's account-regional namespace

The policy and website buckets are created by CloudFormation with
`BucketNamespace: account-regional`. Set `SAM_ARTIFACT_BUCKET` to the full
name of the pre-created account-regional artifact bucket; the orchestrator
passes it as `--s3-bucket` and never uses `--resolve-s3`.

Required deployment inputs. Edit the configuration block at the top of
[`deploy-all.sh`](deploy-all.sh), or override the same variables in the
environment before invoking it:

```text
AWS_REGION=us-east-1
SAM_ARTIFACT_BUCKET=<full account-regional artifact bucket name>
BEDROCK_MODEL_ID=<initial model or inference profile ID for AppConfig>
BEDROCK_RESOURCE_ARNS=<comma-separated allowed model/inference-profile ARNs>
ALLOWED_ORIGIN=<CloudFront HTTPS origin>
```

These values are placeholders and must be set for the target account. The
deployed website should use its CloudFront HTTPS URL for `ALLOWED_ORIGIN`.
`http://localhost:3000` is only a local-development or temporary bootstrap
origin before the CloudFront URL exists.

Validate the manifest and stack contracts without changing AWS:

```bash
python3 -m pip install -r requirements-deploy.txt
./deploy-all.sh --plan
```

After reviewing the plan and explicitly approving the AWS change, run the
full deployment with the required values:

```bash
./deploy-all.sh --region us-east-1
```

The orchestrator runs `sam build` then `sam deploy` for each stack, seeds the
synthetic cases, builds and publishes `out/` behind CloudFront, and runs the
post-deployment smoke test. Targeted retries are supported with
`--stack service`, `--stack web`, or `--from service`.

The `prompt` stack creates the Bedrock Prompt Management draft and immutable
prompt version, then publishes an AWS AppConfig hosted configuration containing
the active model ID, prompt version, and generation settings. After deployment,
an operator can change the active model by deploying a new AppConfig
configuration version, as long as its model ARN is included in
`BEDROCK_RESOURCE_ARNS`.

To switch the active model through the modeled AppConfig stack, update the
model input and deploy only that stack with the same artifact bucket:

```bash
SAM_ARTIFACT_BUCKET=... \
BEDROCK_MODEL_ID=... \
./deploy-all.sh --stack prompt --region us-east-1
```

The selected model must already be covered by the service stack's
`BEDROCK_RESOURCE_ARNS` allowlist.

No direct CloudFormation write command is used by the deployment code.

## Demo panel

Set `NEXT_PUBLIC_DEMO_MODE=true` to show floating demo controls: toggle mock streaming, fail after N chunks, simulate 400/401/403/429/500/503, simulate a network disconnect, and reset.

#!/usr/bin/env bash
set -euo pipefail

# Required deployment inputs. Replace these placeholders before deploying, or
# override them in the environment when invoking this script. ALLOWED_ORIGIN
# must be the exact browser origin that calls the API, normally the CloudFront
# URL after the web stack has been created.
SAM_ARTIFACT_BUCKET="${SAM_ARTIFACT_BUCKET:-your-account-regional-sam-artifact-bucket}"
BEDROCK_MODEL_ID="${BEDROCK_MODEL_ID:-amazon.nova-lite-v1:0}"
BEDROCK_RESOURCE_ARNS="${BEDROCK_RESOURCE_ARNS:-arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-lite-v1:0}"
ALLOWED_ORIGIN="${ALLOWED_ORIGIN:-https://your-cloudfront-domain.cloudfront.net}"

if [[ "$SAM_ARTIFACT_BUCKET" == "your-account-regional-sam-artifact-bucket" ||
  "$ALLOWED_ORIGIN" == "https://your-cloudfront-domain.cloudfront.net" ]]; then
  printf '%s\n' \
    'Set the required deployment inputs in deploy-all.sh or override them in the environment:' \
    '  SAM_ARTIFACT_BUCKET=your-account-regional-sam-artifact-bucket' \
    '  BEDROCK_MODEL_ID=amazon.nova-lite-v1:0' \
    '  BEDROCK_RESOURCE_ARNS=arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-lite-v1:0' \
    '  ALLOWED_ORIGIN=https://your-cloudfront-domain.cloudfront.net' >&2
  exit 1
fi

export SAM_ARTIFACT_BUCKET BEDROCK_MODEL_ID BEDROCK_RESOURCE_ARNS ALLOWED_ORIGIN

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$script_dir"
export PYTHONPATH="$script_dir${PYTHONPATH:+:$PYTHONPATH}"
exec python3 -m cloudformation.orchestrate "$@"

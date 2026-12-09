from __future__ import annotations

from dataclasses import dataclass
import certifi
import json
import mimetypes
from pathlib import Path
import shutil
import ssl
import subprocess
import urllib.request
import uuid
from typing import Any, Mapping

import boto3

from .deploy import DeploymentContext
from .manifest import DeploymentManifest


@dataclass
class LifecycleContext:
    manifest: DeploymentManifest
    deployment_context: DeploymentContext
    region: str
    repository_root: Path
    environment: Mapping[str, str]
    dry_run: bool = False


def _require_output(context: DeploymentContext, key: str) -> str:
    value = context.get(f"CF_OUT_{key}")
    if not value:
        raise RuntimeError(f"missing deployment output CF_OUT_{key}")
    return str(value)


def seed_fixtures(ctx: LifecycleContext) -> None:
    if ctx.dry_run:
        print("[plan] seed_fixtures")
        return
    table_name = _require_output(ctx.deployment_context, "CasesTableName")
    fixture_path = ctx.repository_root / "infra" / "fixtures" / "cases.json"
    with fixture_path.open(encoding="utf-8") as handle:
        fixtures = json.load(handle)
    table = boto3.resource("dynamodb", region_name=ctx.region).Table(table_name)
    for item in fixtures:
        table.put_item(Item=item)

    policy_bucket = _require_output(ctx.deployment_context, "PolicyBucketName")
    policy_path = ctx.repository_root / "infra" / "fixtures" / "policies.json"
    with policy_path.open(encoding="utf-8") as handle:
        policies = json.load(handle)
    s3 = boto3.client("s3", region_name=ctx.region)
    for policy in policies:
        s3.put_object(
            Bucket=policy_bucket,
            Key=f"policies/{policy['id']}.json",
            Body=json.dumps(policy).encode("utf-8"),
            ContentType="application/json",
            CacheControl="no-cache",
        )
    print(f"Seeded {len(fixtures)} synthetic cases into {table_name} and {len(policies)} policies into {policy_bucket}.")


def _package_manager() -> list[str]:
    if shutil.which("pnpm"):
        return ["pnpm"]
    if shutil.which("corepack"):
        try:
            subprocess.run(["corepack", "pnpm", "--version"], check=True, capture_output=True, text=True)
            return ["corepack", "pnpm"]
        except (OSError, subprocess.CalledProcessError):
            pass
    if shutil.which("npx"):
        return ["npx", "--yes", "pnpm@12.3.4"]
    raise RuntimeError("pnpm, a working Corepack installation, or npx is required to build the frontend")


def build_frontend(ctx: LifecycleContext) -> None:
    if ctx.dry_run:
        print("[plan] build_frontend")
        return
    frontend_root = ctx.repository_root
    env = dict(ctx.environment)
    required_outputs = {
        "NEXT_PUBLIC_COGNITO_USER_POOL_ID": "UserPoolId",
        "NEXT_PUBLIC_COGNITO_CLIENT_ID": "UserPoolClientId",
        "NEXT_PUBLIC_COGNITO_REGION": "UserPoolRegion",
        "NEXT_PUBLIC_COPILOT_API_URL": "ApiBaseUrl",
    }
    for variable, output in required_outputs.items():
        env[variable] = _require_output(ctx.deployment_context, output)
    env["NEXT_PUBLIC_DEMO_MODE"] = "false"
    manager = _package_manager()
    if manager[0] == "npx":
        env.setdefault("NPM_CONFIG_CACHE", str(frontend_root / ".npm-cache"))
    subprocess.run([*manager, "install", "--frozen-lockfile"], cwd=frontend_root, env=env, check=True)
    subprocess.run([*manager, "run", "build"], cwd=frontend_root, env=env, check=True)


def _upload_file(s3_client: Any, bucket: str, path: Path, root: Path) -> None:
    relative = path.relative_to(root).as_posix()
    content_type, _ = mimetypes.guess_type(path.name)
    extra = {"ContentType": content_type or "application/octet-stream"}
    if path.suffix in {".html", ".json"}:
        extra["CacheControl"] = "no-cache, no-store, must-revalidate"
    else:
        extra["CacheControl"] = "public, max-age=31536000, immutable"
    s3_client.upload_file(str(path), bucket, relative, ExtraArgs=extra)


def publish_frontend(ctx: LifecycleContext) -> None:
    if ctx.dry_run:
        print("[plan] publish_frontend")
        return
    output_root = ctx.repository_root / "out"
    if not output_root.is_dir():
        raise RuntimeError(f"frontend build output does not exist: {output_root}")
    bucket = _require_output(ctx.deployment_context, "SiteBucketName")
    distribution_id = _require_output(ctx.deployment_context, "CloudFrontDistributionId")
    s3_client = boto3.client("s3", region_name=ctx.region)
    for path in output_root.rglob("*"):
        if path.is_file():
            _upload_file(s3_client, bucket, path, output_root)
    boto3.client("cloudfront", region_name=ctx.region).create_invalidation(
        DistributionId=distribution_id,
        InvalidationBatch={"Paths": {"Quantity": 1, "Items": ["/*"]}, "CallerReference": str(uuid.uuid4())},
    )
    print(f"Published {output_root} to {bucket} and invalidated {distribution_id}.")


def smoke_test(ctx: LifecycleContext) -> None:
    if ctx.dry_run:
        print("[plan] smoke_test")
        return
    site_url = _require_output(ctx.deployment_context, "SiteUrl")
    tls_context = ssl.create_default_context(cafile=certifi.where())
    with urllib.request.urlopen(site_url, timeout=20, context=tls_context) as response:
        if response.status >= 400:
            raise RuntimeError(f"site smoke test returned HTTP {response.status}")
        body = response.read(100_000).decode("utf-8", errors="replace")
    if "Resolve Copilot" not in body:
        raise RuntimeError("site smoke test did not find Resolve Copilot in the response")
    print(f"Smoke test passed for {site_url}.")


HANDLERS = {
    "seed_fixtures": seed_fixtures,
    "build_frontend": build_frontend,
    "publish_frontend": publish_frontend,
    "smoke_test": smoke_test,
}

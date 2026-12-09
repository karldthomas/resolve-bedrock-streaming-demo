from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys
from typing import Any

from .deploy import DeploymentContext, hydrate_predecessor_outputs
from .lifecycle import HANDLERS, LifecycleContext
from .manifest import DeploymentManifest, ManifestError, StepSpec, load_manifest
from .sam_deploy import SamAdapter
from .validate import validate


def parse_overrides(items: list[str]) -> dict[str, str]:
    values: dict[str, str] = {}
    for item in items:
        if "=" not in item:
            raise ManifestError(f"parameter override must use Name=Value: {item}")
        key, value = item.split("=", 1)
        if not key:
            raise ManifestError(f"parameter override has an empty name: {item}")
        values[key] = value
    return values


def steps_before(manifest: DeploymentManifest, stack_id: str, selected: set[str], completed: set[str]) -> list[StepSpec]:
    result = []
    for step in manifest.steps:
        if stack_id not in step.before:
            continue
        if all(after in completed or after not in selected for after in step.after):
            result.append(step)
    return result


def steps_after(manifest: DeploymentManifest, stack_id: str) -> list[StepSpec]:
    return [step for step in manifest.steps if stack_id in step.after and not step.before]


def run_step(step: StepSpec, ctx: LifecycleContext) -> None:
    handler = HANDLERS.get(step.handler)
    if handler is None:
        raise ManifestError(f"handler is not allow-listed: {step.handler}")
    handler(ctx)


def print_plan(manifest: DeploymentManifest, stack_ids: list[str], *, artifact_bucket: str | None) -> None:
    print(f"Application: {manifest.name}")
    print("Stack names:")
    for stack_id in stack_ids:
        print(f"  {stack_id}: {manifest.stack_name(stack_id)}")
    print("Lifecycle steps:")
    for step in manifest.steps:
        print(f"  {step.id}: {step.handler} before={list(step.before)} after={list(step.after)}")
    print(f"Artifact bucket: {artifact_bucket or '<SAM_ARTIFACT_BUCKET required for deployment>'}")


def run(args: argparse.Namespace) -> int:
    manifest = validate(args.manifest, include_cfn_lint=args.cfn_lint)
    stack_ids = manifest.plan_order(stack=args.stack, from_stack=args.from_stack)
    artifact_bucket = args.artifact_bucket or os.environ.get("SAM_ARTIFACT_BUCKET")
    context_path = Path(args.context)
    context = DeploymentContext()
    context.load(context_path)

    if args.plan:
        print_plan(manifest, stack_ids, artifact_bucket=artifact_bucket)
        return 0
    if not artifact_bucket:
        raise ManifestError("SAM_ARTIFACT_BUCKET or --artifact-bucket is required for deployment")
    if not args.region:
        raise ManifestError("--region or AWS_REGION/AWS_DEFAULT_REGION is required for deployment")

    overrides = parse_overrides(args.parameter)
    selected = set(stack_ids)
    completed: set[str] = set()
    lifecycle_context = LifecycleContext(
        manifest=manifest,
        deployment_context=context,
        region=args.region,
        repository_root=manifest.path.parent.parent,
        environment=os.environ,
    )
    adapter = SamAdapter(manifest, context, args.region, artifact_bucket)

    for stack_id in stack_ids:
        # Hydrate dependencies before lifecycle hooks as well as before the
        # stack deploy. This makes targeted retries (for example, --stack web)
        # independent of a stale or missing local context file.
        hydrate_predecessor_outputs(manifest, stack_id, context, region=args.region)
        for step in steps_before(manifest, stack_id, selected, completed):
            run_step(step, lifecycle_context)
        stack = manifest.stack_by_id[stack_id]
        adapter.deploy_stack(stack, overrides=overrides, environment=os.environ)
        context.save(context_path)
        completed.add(stack_id)
        lifecycle_context.deployment_context = context
        for step in steps_after(manifest, stack_id):
            run_step(step, lifecycle_context)
        context.save(context_path)

    # Run after-only hooks that are attached to a final stack and were not
    # reached by the per-stack loop when a targeted plan omitted their anchor.
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Deploy Resolve Copilot stacks through SAM only.")
    parser.add_argument("--manifest", default="infra/manifest.yaml")
    parser.add_argument("--stack", help="deploy only this stack after predecessor hydration")
    parser.add_argument("--from", dest="from_stack", help="deploy this stack and downstream stacks")
    parser.add_argument("--plan", action="store_true", help="validate and print the plan without AWS calls")
    parser.add_argument("--region", default=os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION"))
    parser.add_argument("--artifact-bucket", help="account-regional SAM artifact bucket")
    parser.add_argument("--context", default=".deploy/context.json")
    parser.add_argument("--parameter", action="append", default=[], help="override a template parameter as Name=Value")
    parser.add_argument("--cfn-lint", action="store_true")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return run(args)
    except (ManifestError, RuntimeError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

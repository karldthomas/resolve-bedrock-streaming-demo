from __future__ import annotations

from dataclasses import dataclass, field
import json
import os
from pathlib import Path
import re
from typing import Any, Mapping

import boto3
import yaml

from .manifest import DeploymentManifest, ManifestError, StackSpec


PLACEHOLDER = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}")


class ConfigurationError(ValueError):
    """Raised when deployment configuration cannot be resolved safely."""


@dataclass
class DeploymentContext:
    values: dict[str, Any] = field(default_factory=dict)

    def get(self, key: str, default: Any = None) -> Any:
        return self.values.get(key, default)

    def set_outputs(self, outputs: Mapping[str, Any]) -> None:
        for key, value in outputs.items():
            self.values[f"CF_OUT_{key}"] = value

    def load(self, path: str | Path) -> None:
        context_path = Path(path)
        if not context_path.exists():
            return
        with context_path.open(encoding="utf-8") as handle:
            payload = json.load(handle)
        if isinstance(payload, dict) and isinstance(payload.get("values"), dict):
            self.values.update(payload["values"])
        elif isinstance(payload, dict):
            self.values.update(payload)

    def save(self, path: str | Path) -> None:
        context_path = Path(path)
        context_path.parent.mkdir(parents=True, exist_ok=True)
        with context_path.open("w", encoding="utf-8") as handle:
            json.dump({"values": self.values}, handle, indent=2, sort_keys=True)
            handle.write("\n")


def load_config(path: str | Path) -> dict[str, Any]:
    with Path(path).open(encoding="utf-8") as handle:
        payload = yaml.safe_load(handle)
    if not isinstance(payload, dict) or not isinstance(payload.get("parameters"), dict):
        raise ConfigurationError(f"configuration must contain a parameters mapping: {path}")
    return payload["parameters"]


def _stringify(value: Any) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value)


def resolve_value(
    value: Any,
    *,
    context: DeploymentContext,
    overrides: Mapping[str, Any],
    environment: Mapping[str, str],
    allow_unresolved: bool,
    key: str,
    default_values: Mapping[str, Any] | None = None,
) -> Any:
    if value is None:
        return value
    if not isinstance(value, str):
        return value

    defaults = default_values or {}

    def replacement(match: re.Match[str]) -> str:
        placeholder = match.group(1)
        if placeholder in overrides:
            return _stringify(overrides[placeholder])
        if placeholder in context.values:
            return _stringify(context.values[placeholder])
        if placeholder in environment:
            return environment[placeholder]
        if placeholder in defaults:
            return _stringify(defaults[placeholder])
        if allow_unresolved:
            return match.group(0)
        raise ConfigurationError(f"unresolved placeholder {match.group(0)} in parameter {key}")

    resolved = value
    for _ in range(8):
        next_value = PLACEHOLDER.sub(replacement, resolved)
        if next_value == resolved:
            break
        resolved = next_value
    if PLACEHOLDER.search(resolved) and not allow_unresolved:
        raise ConfigurationError(f"unresolved placeholder in parameter {key}: {resolved}")
    return resolved


def resolve_parameters(
    config_path: str | Path,
    *,
    context: DeploymentContext,
    overrides: Mapping[str, Any] | None = None,
    environment: Mapping[str, str] | None = None,
    allow_unresolved: bool = False,
) -> dict[str, Any]:
    raw_parameters = load_config(config_path)
    explicit = dict(overrides or {})
    env = dict(environment or os.environ)
    defaults = {
        name: entry.get("Default") if isinstance(entry, dict) else None
        for name, entry in raw_parameters.items()
    }
    resolved: dict[str, Any] = {}

    for name, entry in raw_parameters.items():
        if not isinstance(name, str):
            raise ConfigurationError(f"parameter names must be strings in {config_path}")
        if isinstance(entry, dict):
            environment_name = entry.get("Environment")
            required = bool(entry.get("Required", False))
            default = entry.get("Default")
            if name in explicit:
                raw_value = explicit[name]
            elif name in context.values:
                raw_value = context.values[name]
            elif environment_name and environment_name in env:
                raw_value = env[environment_name]
            elif default is not None:
                raw_value = default
            elif required:
                raise ConfigurationError(f"required parameter is not configured: {name}")
            else:
                raw_value = ""
        else:
            raw_value = explicit.get(name, entry)

        resolved[name] = resolve_value(
            raw_value,
            context=context,
            overrides=explicit,
            environment=env,
            allow_unresolved=allow_unresolved,
            key=name,
            default_values=defaults,
        )
        if isinstance(entry, dict) and entry.get("Required") and not str(resolved[name]).strip():
            raise ConfigurationError(f"required parameter is empty: {name}")

    return resolved


def parameter_overrides(values: Mapping[str, Any]) -> list[str]:
    # SAM's `--parameter-overrides` parser rejects an empty `Key=` token.
    # Optional template parameters should use their CloudFormation default
    # when the resolved configuration is empty, while required parameters have
    # already been rejected by resolve_parameters above.
    return [
        f"{key}={_stringify(values[key])}"
        for key in sorted(values)
        if values[key] is not None and _stringify(values[key]) != ""
    ]


def stack_dependencies(manifest: DeploymentManifest, stack_id: str) -> set[str]:
    if stack_id not in manifest.stack_by_id:
        raise ManifestError(f"unknown stack: {stack_id}")
    return manifest.dependency_closure([stack_id]) - {stack_id}


def hydrate_predecessor_outputs(
    manifest: DeploymentManifest,
    stack_id: str,
    context: DeploymentContext,
    *,
    region: str,
    cloudformation_client: Any | None = None,
) -> None:
    client = cloudformation_client or boto3.client("cloudformation", region_name=region)
    ordered = manifest.canonical_order()
    predecessors = stack_dependencies(manifest, stack_id)
    for predecessor in ordered:
        if predecessor not in predecessors:
            continue
        stack_name = manifest.stack_name(predecessor)
        try:
            response = client.describe_stacks(StackName=stack_name)
        except Exception as exc:  # boto3's concrete exception differs by client setup
            raise ConfigurationError(f"could not hydrate outputs for {stack_name}: {exc}") from exc
        stacks = response.get("Stacks", [])
        if not stacks:
            raise ConfigurationError(f"CloudFormation returned no stack for {stack_name}")
        outputs = {item["OutputKey"]: item.get("OutputValue", "") for item in stacks[0].get("Outputs", [])}
        context.set_outputs(outputs)


def hydrate_all_outputs(manifest: DeploymentManifest, context: DeploymentContext, *, region: str, cloudformation_client: Any | None = None) -> None:
    client = cloudformation_client or boto3.client("cloudformation", region_name=region)
    for stack_id in manifest.canonical_order():
        stack_name = manifest.stack_name(stack_id)
        try:
            response = client.describe_stacks(StackName=stack_name)
        except Exception:
            continue
        stacks = response.get("Stacks", [])
        if stacks:
            context.set_outputs({item["OutputKey"]: item.get("OutputValue", "") for item in stacks[0].get("Outputs", [])})


def resolve_stack_config(
    stack: StackSpec,
    context: DeploymentContext,
    *,
    overrides: Mapping[str, Any] | None = None,
    environment: Mapping[str, str] | None = None,
    allow_unresolved: bool = False,
) -> dict[str, Any]:
    return resolve_parameters(
        stack.config,
        context=context,
        overrides=overrides,
        environment=environment,
        allow_unresolved=allow_unresolved,
    )

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import re
from typing import Any

import yaml


IDENTIFIER = re.compile(r"^[a-z][a-z0-9-]*$")
HANDLER_IDENTIFIER = re.compile(r"^[a-z][a-z0-9_]*$")
STACK_NAME_FIELD = re.compile(r"\{([a-zA-Z_][a-zA-Z0-9_]*)\}")


class ManifestError(ValueError):
    """Raised when the deployment manifest violates the repository contract."""


@dataclass(frozen=True)
class StackSpec:
    id: str
    template: Path
    config: Path
    depends_on: tuple[str, ...]


@dataclass(frozen=True)
class StepSpec:
    id: str
    handler: str
    before: tuple[str, ...]
    after: tuple[str, ...]


@dataclass(frozen=True)
class DeploymentManifest:
    path: Path
    version: int
    name: str
    stack_name_pattern: str
    stacks: tuple[StackSpec, ...]
    steps: tuple[StepSpec, ...]

    @property
    def stack_by_id(self) -> dict[str, StackSpec]:
        return {stack.id: stack for stack in self.stacks}

    @property
    def step_by_id(self) -> dict[str, StepSpec]:
        return {step.id: step for step in self.steps}

    def canonical_order(self) -> list[str]:
        """Stable topological sort: manifest order breaks dependency ties."""
        stack_ids = [stack.id for stack in self.stacks]
        dependencies = {stack.id: set(stack.depends_on) for stack in self.stacks}
        result: list[str] = []
        while dependencies:
            ready = [stack_id for stack_id in stack_ids if stack_id in dependencies and not dependencies[stack_id]]
            if not ready:
                raise ManifestError("stack dependency graph contains a cycle")
            for stack_id in ready:
                result.append(stack_id)
                del dependencies[stack_id]
            for remaining in dependencies.values():
                remaining.difference_update(ready)
        return result

    def dependency_closure(self, stack_ids: list[str]) -> set[str]:
        by_id = self.stack_by_id
        result: set[str] = set()

        def visit(stack_id: str) -> None:
            if stack_id in result:
                return
            result.add(stack_id)
            for dependency in by_id[stack_id].depends_on:
                visit(dependency)

        for stack_id in stack_ids:
            visit(stack_id)
        return result

    def downstream_closure(self, stack_id: str) -> set[str]:
        result = {stack_id}
        changed = True
        while changed:
            changed = False
            for stack in self.stacks:
                if stack.id not in result and any(dependency in result for dependency in stack.depends_on):
                    result.add(stack.id)
                    changed = True
        return result

    def plan_order(self, stack: str | None = None, from_stack: str | None = None) -> list[str]:
        if stack and from_stack:
            raise ManifestError("--stack and --from are mutually exclusive")
        if stack:
            if stack not in self.stack_by_id:
                raise ManifestError(f"unknown stack: {stack}")
            selected = {stack}
        elif from_stack:
            if from_stack not in self.stack_by_id:
                raise ManifestError(f"unknown stack: {from_stack}")
            selected = self.downstream_closure(from_stack)
        else:
            selected = set(self.stack_by_id)
        return [stack_id for stack_id in self.canonical_order() if stack_id in selected]

    def stack_name(self, stack_id: str) -> str:
        if stack_id not in self.stack_by_id:
            raise ManifestError(f"unknown stack: {stack_id}")
        try:
            name = self.stack_name_pattern.format(name=self.name, id=stack_id)
        except KeyError as exc:
            raise ManifestError(f"unsupported stack name field: {exc.args[0]}") from exc
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]*", name):
            raise ManifestError(f"rendered stack name is invalid: {name}")
        return name


def _load_yaml(path: Path) -> dict[str, Any]:
    try:
        with path.open(encoding="utf-8") as handle:
            value = yaml.safe_load(handle)
    except OSError as exc:
        raise ManifestError(f"cannot read manifest {path}: {exc}") from exc
    if not isinstance(value, dict):
        raise ManifestError("manifest root must be a mapping")
    return value


def _relative_path(base: Path, raw: Any, field: str) -> Path:
    if not isinstance(raw, str) or not raw:
        raise ManifestError(f"{field} must be a non-empty relative path")
    candidate = (base / raw).resolve()
    try:
        candidate.relative_to(base.resolve())
    except ValueError as exc:
        raise ManifestError(f"{field} escapes the manifest directory: {raw}") from exc
    return candidate


def _tuple_strings(value: Any, field: str) -> tuple[str, ...]:
    if value is None:
        return ()
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        raise ManifestError(f"{field} must be a list of strings")
    return tuple(value)


def load_manifest(path: str | Path) -> DeploymentManifest:
    manifest_path = Path(path).resolve()
    raw = _load_yaml(manifest_path)
    base = manifest_path.parent

    version = raw.get("version")
    if version != 1:
        raise ManifestError(f"unsupported manifest version: {version!r}")
    name = raw.get("name")
    if not isinstance(name, str) or not IDENTIFIER.fullmatch(name):
        raise ManifestError("name must be a lowercase identifier")
    pattern = raw.get("stack_name_pattern")
    if not isinstance(pattern, str) or not pattern:
        raise ManifestError("stack_name_pattern must be a non-empty string")
    fields = set(STACK_NAME_FIELD.findall(pattern))
    if not fields <= {"name", "id"}:
        raise ManifestError("stack names may use only {name} and {id}; environment names are not allowed")

    raw_stacks = raw.get("stacks")
    if not isinstance(raw_stacks, list) or not raw_stacks:
        raise ManifestError("stacks must be a non-empty list")
    stack_ids: set[str] = set()
    stacks: list[StackSpec] = []
    for index, item in enumerate(raw_stacks):
        if not isinstance(item, dict):
            raise ManifestError(f"stack {index} must be a mapping")
        stack_id = item.get("id")
        if not isinstance(stack_id, str) or not IDENTIFIER.fullmatch(stack_id):
            raise ManifestError(f"stack {index} has an invalid id")
        if stack_id in stack_ids:
            raise ManifestError(f"duplicate stack id: {stack_id}")
        stack_ids.add(stack_id)
        template = _relative_path(base, item.get("template"), f"stack {stack_id} template")
        config_raw = item.get("config") or f"config/{Path(str(item.get('template', stack_id))).stem}.yaml"
        config = _relative_path(base, config_raw, f"stack {stack_id} config")
        if not template.is_file():
            raise ManifestError(f"missing template for stack {stack_id}: {template}")
        if not config.is_file():
            raise ManifestError(f"missing config for stack {stack_id}: {config}")
        stacks.append(StackSpec(stack_id, template, config, _tuple_strings(item.get("depends_on"), f"stack {stack_id} depends_on")))

    for stack in stacks:
        unknown = set(stack.depends_on) - stack_ids
        if unknown:
            raise ManifestError(f"stack {stack.id} depends on unknown stacks: {sorted(unknown)}")
        if stack.id in stack.depends_on:
            raise ManifestError(f"stack {stack.id} cannot depend on itself")

    raw_steps = raw.get("steps", [])
    if not isinstance(raw_steps, list):
        raise ManifestError("steps must be a list")
    step_ids: set[str] = set()
    steps: list[StepSpec] = []
    for index, item in enumerate(raw_steps):
        if not isinstance(item, dict):
            raise ManifestError(f"step {index} must be a mapping")
        step_id = item.get("id")
        handler = item.get("handler")
        if not isinstance(step_id, str) or not IDENTIFIER.fullmatch(step_id):
            raise ManifestError(f"step {index} has an invalid id")
        if step_id in step_ids or step_id in stack_ids:
            raise ManifestError(f"duplicate lifecycle or stack id: {step_id}")
        if not isinstance(handler, str) or not HANDLER_IDENTIFIER.fullmatch(handler):
            raise ManifestError(f"step {step_id} has an invalid handler")
        step_ids.add(step_id)
        before = _tuple_strings(item.get("before"), f"step {step_id} before")
        after = _tuple_strings(item.get("after"), f"step {step_id} after")
        if not before and not after:
            raise ManifestError(f"step {step_id} needs an after or before boundary")
        unknown_boundaries = (set(before) | set(after)) - stack_ids
        if unknown_boundaries:
            raise ManifestError(f"step {step_id} references unknown stacks: {sorted(unknown_boundaries)}")
        steps.append(StepSpec(step_id, handler, before, after))

    manifest = DeploymentManifest(manifest_path, version, name, pattern, tuple(stacks), tuple(steps))
    order = manifest.canonical_order()
    positions = {stack_id: index for index, stack_id in enumerate(order)}
    for step in steps:
        if step.after and step.before and max(positions[item] for item in step.after) >= min(positions[item] for item in step.before):
            raise ManifestError(f"step {step.id} has invalid after/before ordering")
    for stack_id in stack_ids:
        manifest.stack_name(stack_id)
    return manifest

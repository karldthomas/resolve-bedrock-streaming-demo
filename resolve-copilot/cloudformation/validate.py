from __future__ import annotations

import argparse
from pathlib import Path
import shutil
import subprocess
from typing import Any

import yaml

from .deploy import load_config
from .manifest import DeploymentManifest, ManifestError, load_manifest


class TemplateLoader(yaml.SafeLoader):
    pass


def _unknown_tag(loader: TemplateLoader, node: yaml.Node) -> Any:
    if isinstance(node, yaml.MappingNode):
        return loader.construct_mapping(node, deep=True)
    if isinstance(node, yaml.SequenceNode):
        return loader.construct_sequence(node, deep=True)
    return loader.construct_scalar(node)


TemplateLoader.add_constructor(None, _unknown_tag)


def load_template_parameters(path: Path) -> set[str]:
    with path.open(encoding="utf-8") as handle:
        payload = yaml.load(handle, Loader=TemplateLoader)
    if not isinstance(payload, dict):
        raise ManifestError(f"template root must be a mapping: {path}")
    parameters = payload.get("Parameters", {})
    if not isinstance(parameters, dict):
        raise ManifestError(f"template Parameters must be a mapping: {path}")
    return set(parameters)


def validate_stack_contracts(manifest: DeploymentManifest) -> list[str]:
    errors: list[str] = []
    for stack in manifest.stacks:
        try:
            template_parameters = load_template_parameters(stack.template)
            config_parameters = set(load_config(stack.config))
        except (OSError, ValueError, yaml.YAMLError) as exc:
            errors.append(f"{stack.id}: {exc}")
            continue
        missing = template_parameters - config_parameters
        extra = config_parameters - template_parameters
        if missing:
            errors.append(f"{stack.id}: missing configuration entries: {sorted(missing)}")
        if extra:
            errors.append(f"{stack.id}: configuration entries not present in template: {sorted(extra)}")
    return errors


def run_cfn_lint(manifest: DeploymentManifest) -> list[str]:
    if not shutil.which("cfn-lint"):
        return []
    errors: list[str] = []
    for stack in manifest.stacks:
        result = subprocess.run(["cfn-lint", "--template", str(stack.template)], capture_output=True, text=True)
        if result.returncode:
            output = (result.stdout + result.stderr).strip()
            errors.append(f"{stack.id}: cfn-lint failed\n{output}")
    return errors


def validate(manifest_path: str | Path, *, include_cfn_lint: bool = False) -> DeploymentManifest:
    manifest = load_manifest(manifest_path)
    errors = validate_stack_contracts(manifest)
    if include_cfn_lint:
        errors.extend(run_cfn_lint(manifest))
    if errors:
        raise ManifestError("\n".join(errors))
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate Resolve Copilot deployment contracts.")
    parser.add_argument("--manifest", default="infra/manifest.yaml")
    parser.add_argument("--cfn-lint", action="store_true")
    args = parser.parse_args()
    try:
        manifest = validate(args.manifest, include_cfn_lint=args.cfn_lint)
    except ManifestError as exc:
        print(f"ERROR: {exc}")
        return 1
    print("Manifest and stack contracts are valid.")
    print("Canonical order:", " -> ".join(manifest.canonical_order()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

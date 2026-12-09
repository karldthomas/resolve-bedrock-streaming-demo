from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path
import subprocess
import time
from typing import Any, Callable, Mapping

import boto3

from .deploy import DeploymentContext, parameter_overrides, resolve_stack_config
from .manifest import DeploymentManifest, StackSpec


class SamDeploymentError(RuntimeError):
    """Raised when the SAM build/deploy adapter cannot complete."""


Runner = Callable[..., subprocess.CompletedProcess[str]]


@dataclass
class SamAdapter:
    manifest: DeploymentManifest
    context: DeploymentContext
    region: str
    artifact_bucket: str
    sam_binary: str = "sam"
    build_root: Path | None = None
    runner: Runner = subprocess.run
    cloudformation_client: Any | None = None

    def __post_init__(self) -> None:
        if not self.artifact_bucket.strip():
            raise SamDeploymentError("an explicit account-regional SAM artifact bucket is required")
        self.repo_root = self.manifest.path.parent.parent
        self.build_root = self.build_root or self.repo_root / ".aws-sam" / "build"
        self.cache_root = self.repo_root / ".aws-sam" / "cache"

    def build_stack(self, stack: StackSpec) -> Path:
        output_dir = self.build_root / stack.id
        output_dir.mkdir(parents=True, exist_ok=True)
        command = [
            self.sam_binary,
            "build",
            "--template-file",
            str(stack.template),
            "--build-dir",
            str(output_dir),
            "--cache-dir",
            str(self.cache_root),
            "--cached",
        ]
        self._run(command, cwd=self.repo_root)
        built_template = output_dir / "template.yaml"
        if not built_template.is_file():
            raise SamDeploymentError(f"SAM build did not produce {built_template}")
        return built_template

    def deploy_stack(
        self,
        stack: StackSpec,
        *,
        overrides: Mapping[str, Any] | None = None,
        environment: Mapping[str, str] | None = None,
        retries: int = 2,
    ) -> dict[str, str]:
        parameters = resolve_stack_config(stack, self.context, overrides=overrides, environment=environment)
        built_template = self.build_stack(stack)
        command = [
            self.sam_binary,
            "deploy",
            "--template-file",
            str(built_template),
            "--stack-name",
            self.manifest.stack_name(stack.id),
            "--s3-bucket",
            self.artifact_bucket,
            "--s3-prefix",
            f"resolve-copilot/{stack.id}",
            "--region",
            self.region,
            "--capabilities",
            "CAPABILITY_IAM",
            "CAPABILITY_NAMED_IAM",
            "--no-confirm-changeset",
            "--no-fail-on-empty-changeset",
        ]
        overrides_list = parameter_overrides(parameters)
        if overrides_list:
            command.extend(["--parameter-overrides", *overrides_list])

        last_error: Exception | None = None
        for attempt in range(retries + 1):
            try:
                self._run(command, cwd=self.repo_root)
                last_error = None
                break
            except (SamDeploymentError, OSError) as exc:
                last_error = exc
                if attempt >= retries:
                    break
                time.sleep(2**attempt)
        if last_error is not None:
            raise SamDeploymentError(f"SAM deploy failed for {stack.id}: {last_error}") from last_error

        outputs = self.read_outputs(self.manifest.stack_name(stack.id))
        self.context.set_outputs(outputs)
        return outputs

    def read_outputs(self, stack_name: str) -> dict[str, str]:
        client = self.cloudformation_client or boto3.client("cloudformation", region_name=self.region)
        response = client.describe_stacks(StackName=stack_name)
        stacks = response.get("Stacks", [])
        if not stacks:
            raise SamDeploymentError(f"CloudFormation returned no stack after deploying {stack_name}")
        return {item["OutputKey"]: item.get("OutputValue", "") for item in stacks[0].get("Outputs", [])}

    def _run(self, command: list[str], *, cwd: Path) -> subprocess.CompletedProcess[str]:
        environment = os.environ.copy()
        environment.setdefault("NPM_CONFIG_CACHE", str(self.repo_root / ".npm-cache"))
        try:
            return self.runner(command, cwd=str(cwd), env=environment, check=True, text=True)
        except subprocess.CalledProcessError as exc:
            raise SamDeploymentError(f"command failed with exit code {exc.returncode}: {' '.join(command)}") from exc


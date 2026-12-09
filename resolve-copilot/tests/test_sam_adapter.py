from pathlib import Path
import subprocess

from cloudformation.deploy import DeploymentContext
from cloudformation.manifest import load_manifest
from cloudformation.sam_deploy import SamAdapter


ROOT = Path(__file__).parents[1]


class FakeCloudFormation:
    def describe_stacks(self, StackName):
        return {"Stacks": [{"Outputs": [{"OutputKey": "Example", "OutputValue": "value"}]}]}


def test_adapter_builds_then_deploys_with_sam_and_explicit_artifact_bucket(tmp_path, monkeypatch):
    manifest = load_manifest(ROOT / "infra" / "manifest.yaml")
    commands = []
    invocations = []
    monkeypatch.delenv("NPM_CONFIG_CACHE", raising=False)

    def runner(command, **kwargs):
        commands.append(command)
        invocations.append(kwargs)
        if command[1] == "build":
            build_dir = Path(command[command.index("--build-dir") + 1])
            build_dir.mkdir(parents=True, exist_ok=True)
            (build_dir / "template.yaml").write_text("Parameters: {}\n", encoding="utf-8")
        return subprocess.CompletedProcess(command, 0)

    adapter = SamAdapter(
        manifest,
        DeploymentContext(),
        "us-east-1",
        "resolve-copilot-artifacts-123456789012-us-east-1-an",
        build_root=tmp_path / "build",
        runner=runner,
        cloudformation_client=FakeCloudFormation(),
    )
    adapter.deploy_stack(manifest.stack_by_id["identity"], environment={})

    assert commands[0][0:2] == ["sam", "build"]
    assert commands[1][0:2] == ["sam", "deploy"]
    assert "--s3-bucket" in commands[1]
    assert "--resolve-s3" not in commands[1]
    assert invocations[0]["env"]["NPM_CONFIG_CACHE"] == str(ROOT / ".npm-cache")
    assert adapter.context.get("CF_OUT_Example") == "value"

from pathlib import Path

import pytest

from cloudformation.manifest import ManifestError, load_manifest


ROOT = Path(__file__).parents[1]
MANIFEST = ROOT / "infra" / "manifest.yaml"


def test_manifest_has_stable_order_and_environment_free_names():
    manifest = load_manifest(MANIFEST)
    assert manifest.canonical_order() == ["identity", "data", "prompt", "service", "web"]
    assert manifest.stack_name("service") == "resolve-copilot-service"
    assert manifest.plan_order(stack="web") == ["web"]
    assert manifest.plan_order(from_stack="service") == ["service", "web"]


def test_manifest_rejects_environment_stack_name(tmp_path):
    template = tmp_path / "template.yaml"
    config = tmp_path / "config.yaml"
    template.write_text("Parameters: {}\n", encoding="utf-8")
    config.write_text("version: 1\nparameters: {}\n", encoding="utf-8")
    bad = tmp_path / "manifest.yaml"
    bad.write_text(
        """version: 1
name: sample
stack_name_pattern: '{name}-{environment}-{id}'
stacks:
  - id: app
    template: template.yaml
    config: config.yaml
    depends_on: []
""",
        encoding="utf-8",
    )
    with pytest.raises(ManifestError, match="environment names are not allowed"):
        load_manifest(bad)

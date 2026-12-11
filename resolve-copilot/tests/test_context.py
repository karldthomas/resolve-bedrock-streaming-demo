from pathlib import Path

import pytest

from cloudformation.deploy import ConfigurationError, DeploymentContext, resolve_parameters


ROOT = Path(__file__).parents[1]


def test_context_output_resolves_before_environment():
    context = DeploymentContext(
        {
            "CF_OUT_UserPoolArn": "arn:aws:cognito:example",
            "CF_OUT_CasesTableName": "resolve-copilot-cases",
            "CF_OUT_ReviewTasksTableName": "resolve-copilot-review-tasks",
            "CF_OUT_PolicyBucketName": "resolve-copilot-policy-123456789012-us-east-1-an",
            "CF_OUT_PromptArn": "arn:aws:bedrock:us-east-1:123456789012:prompt/ABC1234567",
            "CF_OUT_AppConfigApplicationId": "abcd",
            "CF_OUT_AppConfigEnvironmentId": "efgh",
            "CF_OUT_AppConfigProfileId": "ijkl",
        }
    )
    values = resolve_parameters(
        ROOT / "infra" / "config" / "service.yaml",
        context=context,
        environment={"BEDROCK_RESOURCE_ARNS": "model-arn", "ALLOWED_ORIGIN": "https://example.test"},
    )
    assert values["CognitoUserPoolArn"] == "arn:aws:cognito:example"
    assert values["AllowedOrigin"] == "https://example.test"


def test_required_parameter_fails_without_value(tmp_path):
    config = tmp_path / "required-config.yaml"
    config.write_text(
        "version: 1\nparameters:\n  RequiredValue:\n    Environment: REQUIRED_VALUE\n    Required: true\n",
        encoding="utf-8",
    )
    with pytest.raises(ConfigurationError, match="required parameter"):
        resolve_parameters(config, context=DeploymentContext(), environment={})


def test_context_round_trip(tmp_path):
    path = tmp_path / "context.json"
    context = DeploymentContext()
    context.set_outputs({"ApiBaseUrl": "https://api.example"})
    context.save(path)
    restored = DeploymentContext()
    restored.load(path)
    assert restored.get("CF_OUT_ApiBaseUrl") == "https://api.example"

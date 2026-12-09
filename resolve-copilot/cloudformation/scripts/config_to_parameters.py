from __future__ import annotations

import argparse
import os

from cloudformation.deploy import DeploymentContext, parameter_overrides, resolve_parameters


def main() -> int:
    parser = argparse.ArgumentParser(description="Convert resolved config to SAM parameter overrides.")
    parser.add_argument("config")
    parser.add_argument("--context", default=".deploy/context.json")
    args = parser.parse_args()

    context = DeploymentContext()
    context.load(args.context)
    values = resolve_parameters(args.config, context=context, environment=os.environ)
    print(" ".join(parameter_overrides(values)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

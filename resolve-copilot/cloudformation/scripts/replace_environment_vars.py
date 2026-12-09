from __future__ import annotations

import argparse
import json
import os

from cloudformation.deploy import DeploymentContext, resolve_parameters


def main() -> int:
    parser = argparse.ArgumentParser(description="Resolve deployment configuration placeholders.")
    parser.add_argument("config")
    parser.add_argument("--context", default=".deploy/context.json")
    parser.add_argument("--allow-unresolved", action="store_true")
    args = parser.parse_args()

    context = DeploymentContext()
    context.load(args.context)
    values = resolve_parameters(args.config, context=context, environment=os.environ, allow_unresolved=args.allow_unresolved)
    print(json.dumps(values, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

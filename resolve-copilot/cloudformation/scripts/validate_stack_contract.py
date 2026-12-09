from __future__ import annotations

import argparse

from cloudformation.validate import validate


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate template/configuration contracts.")
    parser.add_argument("--manifest", default="infra/manifest.yaml")
    args = parser.parse_args()
    validate(args.manifest)
    print("Stack contracts are valid.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

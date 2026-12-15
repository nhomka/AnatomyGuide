"""Validate every file under data/. Exit code 1 on any error.

    python tools/validate.py            # errors and a summary
    python tools/validate.py --warnings # also print warnings
"""
from __future__ import annotations

import sys
from collections import Counter

from dataset import Report, load, validate


def main() -> int:
    report = Report()
    ds = load(report)
    if not report.errors:
        validate(ds, report)
    for e in report.errors:
        print(f"ERROR   {e}")
    if "--warnings" in sys.argv:
        for w in report.warnings:
            print(f"warning {w}")
    if report.no_primary:
        print(f"note    {len(report.no_primary)} verified items have no primary-text pointer yet "
              "(Gray's/Moore/Netter/First Aid); run with --no-primary to list them")
        if "--no-primary" in sys.argv:
            for w in report.no_primary:
                print(f"        {w}")
    nodes = Counter(n["status"] for n in ds.nodes.values())
    edges = Counter(e["status"] for e in ds.edges)
    print(
        f"\n{len(ds.sources)} sources, {len(ds.nodes)} nodes {dict(nodes)}, "
        f"{len(ds.edges)} edges {dict(edges)}; "
        f"{len(report.errors)} errors, {len(report.warnings)} warnings"
    )
    return 1 if report.errors else 0


if __name__ == "__main__":
    sys.exit(main())

"""Compile data/ into dist/graph.json for the app, plus dist/review-queue.json.

graph.json holds verified, provisional and disputed items, each with a
`confidence` field (high, moderate, contested) the app must show. Unverified
and deprecated items are left out. Pass --include-unverified for review
tooling only; never ship that build.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from dataset import ROOT, SHIPPED, Report, confidence_of, load, validate

FORMAT_VERSION = 2  # 2: provisional/disputed items ship with a confidence field


def main() -> int:
    include_all = "--include-unverified" in sys.argv
    report = Report()
    ds = load(report)
    if not report.errors:
        validate(ds, report)
    if report.errors:
        print("\n".join(report.errors))
        print("build refused: fix validation errors first")
        return 1

    def keep(item: dict) -> bool:
        return include_all or item["status"] in SHIPPED

    def tag(item: dict) -> dict:
        out = {k: v for k, v in item.items() if k != "review_note"}
        out["confidence"] = confidence_of(item["status"])
        return out

    nodes = []
    queue = []
    for n in ds.nodes.values():
        if n["status"] != "verified":
            queue.append({"item": "node", "id": n["id"], "status": n["status"], "note": n.get("review_note", "")})
        for a in n.get("attributes", []):
            if a["status"] != "verified":
                queue.append({"item": "attribute", "id": n["id"], "key": a["key"], "status": a["status"],
                              "note": a.get("note", "")})
        if not keep(n):
            continue
        out = tag(n)
        out["attributes"] = [tag(a) for a in n.get("attributes", []) if keep(a)]
        nodes.append(out)
    kept = {n["id"] for n in nodes}
    edges = []
    for e in ds.edges:
        if e["status"] != "verified":
            queue.append({"item": "edge", "type": e["type"], "from": e["from"], "to": e["to"],
                          "status": e["status"], "note": e.get("review_note", "")})
        if keep(e) and e["from"] in kept and e["to"] in kept:
            edges.append(tag(e))

    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    graph = {
        "format_version": FORMAT_VERSION,
        "includes_unverified": include_all,
        "sources": list(ds.sources.values()),
        "nodes": sorted(nodes, key=lambda n: n["id"]),
        "edges": edges,
    }
    (dist / "graph.json").write_text(json.dumps(graph, indent=1, ensure_ascii=False, default=str), encoding="utf-8")
    (dist / "review-queue.json").write_text(json.dumps(queue, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"dist/graph.json: {len(nodes)} nodes, {len(edges)} edges; dist/review-queue.json: {len(queue)} items")
    return 0


if __name__ == "__main__":
    sys.exit(main())

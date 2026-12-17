"""Find part-of paths between two structures in the FMA and in Uberon.

Used to machine-check part_of / member_of_system / located_in claims: a claim
"A is part of B" is supported by an ontology when a chain of part-of
relations (with is_a steps allowed in between) leads from A to B. The printed
path is what goes into a citation's locator, so a reviewer can re-run it.

    python tools/ontology_paths.py FMA:7148 FMA:7152    # stomach -> alimentary system
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache"
FMA_PARTS = {"regional_part_of", "constitutional_part_of", "systemic_part_of", "member_of"}


def load_uberon(path: Path) -> dict[str, dict]:
    out: dict[str, dict] = {}
    cur: dict | None = None
    for line in path.read_text(encoding="utf-8").splitlines():
        if line == "[Term]":
            cur = {"fma": [], "rel": []}
        elif not line.strip():
            if cur and "id" in cur:
                out[cur["id"]] = cur
            cur = None
        elif cur is not None:
            if line.startswith("id: "):
                cur["id"] = line[4:]
            elif line.startswith("name: "):
                cur["name"] = line[6:]
            elif m := re.match(r"xref: (FMA:\d+)", line):
                cur["fma"].append(m.group(1))
            elif m := re.match(r"is_a: (UBERON:\d+)", line):
                cur["rel"].append(("is_a", m.group(1)))
            elif m := re.match(r"relationship: part_of (UBERON:\d+)", line):
                cur["rel"].append(("part_of", m.group(1)))
    return out


def _search(start: str, goal: str, edges) -> list[tuple[str, str]] | None:
    """Breadth-first search; the path must contain at least one part-of step."""
    frontier = [(start, [])]
    seen = {(start, False)}
    while frontier:
        nxt = []
        for node, path in frontier:
            for rel, tgt in edges(node):
                p = path + [(rel, tgt)]
                has_part = any(r != "is_a" for r, _ in p)
                if tgt == goal and has_part:
                    return p
                if (tgt, has_part) not in seen:
                    seen.add((tgt, has_part))
                    nxt.append((tgt, p))
        frontier = nxt
    return None


class Ontologies:
    def __init__(self) -> None:
        self.fma = json.loads((CACHE / "fma-index.json").read_text(encoding="utf-8"))
        self.uberon = load_uberon(CACHE / "uberon-basic.obo")
        self.f2u: dict[str, str] = {}
        for u in self.uberon.values():
            for f in u["fma"]:
                self.f2u.setdefault(f, u["id"])

    def fma_path(self, a: str, b: str):
        def edges(n):
            for rel, ts in self.fma.get(n, {}).get("rel", {}).items():
                if rel in FMA_PARTS or rel == "is_a":
                    for t in ts:
                        yield rel, t
        p = _search(a, b, edges)
        return None if p is None else [(r, self.fma.get(t, {}).get("name", t)) for r, t in p]

    def uberon_path(self, a: str, b: str):
        ua, ub = self.f2u.get(a, a), self.f2u.get(b, b)
        p = _search(ua, ub, lambda n: self.uberon.get(n, {}).get("rel", []))
        return None if p is None else [(r, self.uberon.get(t, {}).get("name", t)) for r, t in p]


def fmt(path) -> str:
    return " > ".join(f"{r} {name}" for r, name in path)


if __name__ == "__main__":
    o = Ontologies()
    a, b = sys.argv[1], sys.argv[2]
    for label, p in (("FMA", o.fma_path(a, b)), ("Uberon", o.uberon_path(a, b))):
        print(f"{label}: {fmt(p) if p else 'no path'}")

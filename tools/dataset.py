"""Load and validate the AnatomyGuide dataset.

The dataset is every YAML file under data/ (except data/sources.yaml, the
source registry). tools/validate.py and tools/build.py both use this module.
"""
from __future__ import annotations

import datetime as dt
import json
from dataclasses import dataclass, field
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
SCHEMA = ROOT / "schema"
SOURCES_FILE = DATA / "sources.yaml"

# Which node kinds each edge type may connect. None = any kind.
EDGE_RULES: dict[str, tuple[set[str] | None, set[str] | None]] = {
    "part_of": ({"structure", "region", "system"}, {"structure", "region", "system"}),
    "member_of_system": ({"structure"}, {"system"}),
    "located_in": ({"structure"}, {"region"}),
    "branch_of": ({"structure"}, {"structure"}),
    "tributary_of": ({"structure"}, {"structure"}),
    "continuous_with": ({"structure"}, {"structure"}),
    "innervated_by": ({"structure", "region"}, {"structure"}),
    "arterial_supply": ({"structure", "region"}, {"structure"}),
    "venous_drainage": ({"structure", "region"}, {"structure"}),
    "lymphatic_drainage": ({"structure", "region"}, {"structure"}),
    "passes_through": ({"structure"}, {"structure"}),
    "origin": ({"structure"}, {"structure"}),
    "insertion": ({"structure"}, {"structure"}),
    "articulates_with": ({"structure"}, {"structure"}),
    "has_function": ({"structure", "system"}, {"physiology"}),
    "affects": ({"pathology"}, {"structure", "system", "region", "physiology"}),
    "related_physiology": (None, None),
}

# Edge types whose endpoints must be different subtypes are not enforced here;
# subtype vocab lives in docs/schema.md and is checked as a warning only.
SUBTYPES = {
    "bone", "bone_feature", "foramen", "canal", "fissure", "joint", "ligament", "cartilage", "duct", "region",
    "muscle", "tendon", "fascia",
    "nerve", "cranial_nerve", "nerve_branch", "ganglion", "plexus", "nucleus", "tract", "brain_region",
    "artery", "vein", "venous_sinus", "lymph_node_group", "lymphatic_vessel",
    "organ", "gland", "mucosa", "space", "cavity", "membrane", "tissue", "cell",
}


@dataclass
class Report:
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    no_primary: list[str] = field(default_factory=list)  # verified items with no Gray's/Moore/Netter/First Aid pointer

    def err(self, where: str, msg: str) -> None:
        self.errors.append(f"{where}: {msg}")

    def warn(self, where: str, msg: str) -> None:
        self.warnings.append(f"{where}: {msg}")


@dataclass
class Dataset:
    sources: dict[str, dict]
    nodes: dict[str, dict]
    edges: list[dict]
    origin: dict[int, str]  # id(obj) -> "file" for messages


def _load_yaml(path: Path):
    with path.open(encoding="utf-8") as fh:
        return yaml.safe_load(fh) or {}


def _schema(name: str) -> Draft202012Validator:
    return Draft202012Validator(json.loads((SCHEMA / name).read_text(encoding="utf-8")))


def load(report: Report) -> Dataset:
    src_doc = _load_yaml(SOURCES_FILE)
    for e in _schema("sources.schema.json").iter_errors(src_doc):
        report.err("data/sources.yaml", f"{'/'.join(map(str, e.path))}: {e.message}")
    sources: dict[str, dict] = {}
    for s in src_doc.get("sources", []):
        if s["id"] in sources:
            report.err("data/sources.yaml", f"duplicate source id {s['id']}")
        sources[s["id"]] = s

    validator = _schema("dataset.schema.json")
    nodes: dict[str, dict] = {}
    edges: list[dict] = []
    origin: dict[int, str] = {}
    for path in sorted(DATA.rglob("*.yaml")):
        if path == SOURCES_FILE:
            continue
        rel = path.relative_to(DATA.parent).as_posix()
        doc = _load_yaml(path)
        bad = False
        for e in validator.iter_errors(doc):
            bad = True
            report.err(rel, f"schema: {'/'.join(map(str, e.path))}: {e.message}")
        if bad:
            continue
        for n in doc.get("nodes", []):
            origin[id(n)] = rel
            if n["id"] in nodes:
                report.err(rel, f"duplicate node id {n['id']} (also in {origin[id(nodes[n['id']])]})")
                continue
            nodes[n["id"]] = n
        for e in doc.get("edges", []):
            origin[id(e)] = rel
            edges.append(e)
    return Dataset(sources, nodes, edges, origin)


# Statuses that reach the app build (each tagged with a confidence level).
SHIPPED = {"verified", "provisional", "disputed"}

# Claims that two ontologies (FMA + Uberon) may verify on their own: identity
# (node citations) and coarse containment. Every other edge type and every
# attribute also needs a checked text source (textbook, review article or expert review).
ONTOLOGY_SUFFICIENT_EDGES = {"part_of", "member_of_system", "located_in"}


def confidence_of(status: str) -> str:
    return {"verified": "high", "provisional": "moderate", "disputed": "contested"}.get(status, "none")


def _check_citations(ds: Dataset, report: Report, where: str, item: dict, needs_text: bool = False) -> None:
    """Enforce the status rules in docs/verification.md for one node, edge or attribute."""
    status, cits = item["status"], item["citations"]
    today = dt.date.today()
    groups: set[str] = set()
    text_groups: set[str] = set()
    for c in cits:
        src = ds.sources.get(c["source"])
        if src is None:
            report.err(where, f"unknown source '{c['source']}'")
            continue
        checked = c.get("checked_on")
        by = c.get("checked_by", "")
        if src["kind"] == "expert_review" and not (checked and by.startswith("human:")):
            report.err(where, f"{c['source']} is an expert review; it needs checked_on and checked_by: human:<name>")
        if not checked:
            continue
        try:
            d = dt.date.fromisoformat(str(checked))
        except ValueError:
            report.err(where, f"bad checked_on date {checked!r}")
            continue
        if d > today:
            report.err(where, f"checked_on {checked} is in the future")
        if not by:
            report.err(where, f"citation of {c['source']} has checked_on but no checked_by")
        if src["access"] == "paywalled" and not by.startswith("human:"):
            report.err(where, f"{c['source']} is paywalled; only a human check may set checked_on")
        groups.add(src["independence_group"])
        if src["kind"] not in ("ontology", "terminology"):
            text_groups.add(src["independence_group"])

    if status == "verified":
        if len(groups) < 2:
            report.err(where, f"status is verified but only {len(groups)} independent checked source(s); "
                              "need 2 (see docs/verification.md)")
        elif needs_text and not text_groups:
            report.err(where, "status is verified but no checked text or expert source (ontologies alone verify "
                              "only identity and part_of/member_of_system/located_in)")
    elif status == "provisional":
        if not groups:
            report.err(where, "status is provisional but no citation is checked; use unverified")
        elif len(groups) >= 2 and (text_groups or not needs_text):
            report.warn(where, "provisional item already meets the verified rule")
    elif status == "disputed":
        if not groups:
            report.err(where, "status is disputed but no citation is checked")
        if not item.get("confidence_note"):
            report.err(where, "disputed items need a confidence_note explaining the disagreement")
    if status in ("verified", "provisional", "disputed") and not any(
            ds.sources[c["source"]]["kind"] in ("primary_text", "atlas") for c in cits if c["source"] in ds.sources):
        report.no_primary.append(where)


def validate(ds: Dataset, report: Report) -> None:
    fma_seen: dict[str, str] = {}
    for nid, n in ds.nodes.items():
        where = f"{ds.origin[id(n)]} node {nid}"
        _check_citations(ds, report, where, n)
        for a in n.get("attributes", []):
            _check_citations(ds, report, f"{where} attribute {a['key']}", a, needs_text=True)
            if a["status"] in SHIPPED and n["status"] not in SHIPPED:
                report.err(where, f"attribute {a['key']} would ship but its node would not")
        st = n.get("subtype")
        if st and st not in SUBTYPES and n["kind"] == "structure":
            report.warn(where, f"subtype '{st}' not in vocabulary")
        fma = n.get("xrefs", {}).get("fma")
        if fma:
            if fma in fma_seen:
                report.err(where, f"FMA id {fma} also used by {fma_seen[fma]}")
            fma_seen[fma] = nid
        if n["status"] in ("unverified", "provisional", "disputed") and not n.get("review_note"):
            report.warn(where, f"{n['status']} without review_note")

    seen_edges: set[tuple] = set()
    for e in ds.edges:
        where = f"{ds.origin[id(e)]} edge {e['type']} {e['from']} -> {e['to']}"
        key = (e["type"], e["from"], e["to"], json.dumps(e.get("qualifiers", {}), sort_keys=True))
        if key in seen_edges:
            report.err(where, "duplicate edge")
        seen_edges.add(key)
        if e["from"] == e["to"]:
            report.err(where, "self-loop")
        a, b = ds.nodes.get(e["from"]), ds.nodes.get(e["to"])
        if a is None:
            report.err(where, f"unknown node {e['from']}")
        if b is None:
            report.err(where, f"unknown node {e['to']}")
        if a is None or b is None:
            continue
        kinds_from, kinds_to = EDGE_RULES[e["type"]]
        if kinds_from and a["kind"] not in kinds_from:
            report.err(where, f"'{e['type']}' cannot start at a {a['kind']}")
        if kinds_to and b["kind"] not in kinds_to:
            report.err(where, f"'{e['type']}' cannot end at a {b['kind']}")
        _check_citations(ds, report, where, e, needs_text=e["type"] not in ONTOLOGY_SUFFICIENT_EDGES)
        if e["status"] in SHIPPED:
            for end in (a, b):
                if end["status"] not in SHIPPED:
                    report.err(where, f"edge would ship but node {end['id']} would not ({end['status']})")
        if e["status"] in ("unverified", "provisional", "disputed") and not e.get("review_note"):
            report.warn(where, f"{e['status']} without review_note")

    _check_part_of_cycles(ds, report)


def _check_part_of_cycles(ds: Dataset, report: Report) -> None:
    for etype in ("part_of", "branch_of", "tributary_of"):
        parents: dict[str, list[str]] = {}
        for e in ds.edges:
            if e["type"] == etype:
                parents.setdefault(e["from"], []).append(e["to"])
        state: dict[str, int] = {}

        def visit(n: str, stack: list[str]) -> None:
            state[n] = 1
            for p in parents.get(n, []):
                if state.get(p) == 1:
                    report.err("graph", f"{etype} cycle: {' -> '.join(stack + [n, p])}")
                elif state.get(p) is None:
                    visit(p, stack + [n])
            state[n] = 2

        for n in list(parents):
            if n not in state:
                visit(n, [])

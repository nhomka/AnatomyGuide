"""Checks that the validator rejects what the verification rule forbids."""
import shutil
import sys
from pathlib import Path

import pytest
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
import dataset  # noqa: E402

REAL_SOURCES = dataset.SOURCES_FILE

CHECKED = {"checked_on": "2026-12-15", "checked_by": "claude-machine"}


def run(tmp_path, monkeypatch, doc):
    data = tmp_path / "data"
    data.mkdir(exist_ok=True)
    shutil.copy(REAL_SOURCES, data / "sources.yaml")
    (data / "t.yaml").write_text(yaml.safe_dump(doc))
    monkeypatch.setattr(dataset, "DATA", data)
    monkeypatch.setattr(dataset, "SOURCES_FILE", data / "sources.yaml")
    rep = dataset.Report()
    ds = dataset.load(rep)
    if not rep.errors:
        dataset.validate(ds, rep)
    return rep.errors


def node(nid, status="verified", cits=None, kind="structure"):
    if cits is None:
        cits = [{"source": "fma", **CHECKED}, {"source": "uberon", **CHECKED}]
    return {"id": nid, "kind": kind, "name": nid, "status": status, "citations": cits}


def test_two_independent_checked_sources_pass(tmp_path, monkeypatch):
    assert run(tmp_path, monkeypatch, {"nodes": [node("ag:a")]}) == []


def test_one_source_cannot_be_verified(tmp_path, monkeypatch):
    errs = run(tmp_path, monkeypatch, {"nodes": [node("ag:a", cits=[{"source": "fma", **CHECKED}])]})
    assert any("independent" in e for e in errs)


def test_same_group_counts_once(tmp_path, monkeypatch):
    cits = [{"source": "statpearls", "locator": "x", **CHECKED}, {"source": "statpearls", "locator": "y", **CHECKED}]
    assert any("independent" in e for e in run(tmp_path, monkeypatch, {"nodes": [node("ag:a", cits=cits)]}))


def test_pointer_does_not_count(tmp_path, monkeypatch):
    cits = [{"source": "fma", **CHECKED}, {"source": "moore-coa-9", "locator": "Ch 9"}]
    assert any("independent" in e for e in run(tmp_path, monkeypatch, {"nodes": [node("ag:a", cits=cits)]}))


def test_paywalled_needs_human(tmp_path, monkeypatch):
    cits = [{"source": "fma", **CHECKED}, {"source": "grays-students-5", "checked_on": "2026-12-15", "checked_by": "claude"}]
    assert any("paywalled" in e for e in run(tmp_path, monkeypatch, {"nodes": [node("ag:a", cits=cits)]}))
    cits[1]["checked_by"] = "human:nathan"
    assert run(tmp_path, monkeypatch, {"nodes": [node("ag:a", cits=cits)]}) == []


def test_edge_rules(tmp_path, monkeypatch):
    doc = {
        "nodes": [node("ag:a"), node("ag:b"), node("ag:c", status="unverified", cits=[])],
        "edges": [
            {"type": "member_of_system", "from": "ag:a", "to": "ag:b", "status": "unverified", "citations": []},
            {"type": "part_of", "from": "ag:a", "to": "ag:c", "status": "verified",
             "citations": [{"source": "fma", **CHECKED}, {"source": "statpearls", **CHECKED}]},
            {"type": "part_of", "from": "ag:a", "to": "ag:missing", "status": "unverified", "citations": []},
        ],
    }
    errs = run(tmp_path, monkeypatch, doc)
    assert any("cannot end at a structure" in e for e in errs)
    assert any("node ag:c would not" in e for e in errs)
    assert any("unknown node ag:missing" in e for e in errs)


def test_part_of_cycle(tmp_path, monkeypatch):
    e = lambda f, t: {"type": "part_of", "from": f, "to": t, "status": "unverified", "citations": []}
    doc = {"nodes": [node("ag:a"), node("ag:b")], "edges": [e("ag:a", "ag:b"), e("ag:b", "ag:a")]}
    assert any("cycle" in x for x in run(tmp_path, monkeypatch, doc))


def test_ontologies_alone_cannot_verify_innervation(tmp_path, monkeypatch):
    onto = [{"source": "fma", **CHECKED}, {"source": "uberon", **CHECKED}]
    doc = {"nodes": [node("ag:a"), node("ag:b")],
           "edges": [{"type": "innervated_by", "from": "ag:a", "to": "ag:b", "status": "verified", "citations": onto}]}
    assert any("no checked text or expert source" in e for e in run(tmp_path, monkeypatch, doc))
    doc["edges"][0]["type"] = "part_of"
    assert run(tmp_path, monkeypatch, doc) == []


def test_provisional_needs_one_checked_source(tmp_path, monkeypatch):
    one = [{"source": "statpearls", "locator": "x", **CHECKED}]
    assert run(tmp_path, monkeypatch, {"nodes": [node("ag:a", status="provisional", cits=one)]}) == []
    pointer = [{"source": "grays-students-5", "locator": "Ch 1"}]
    errs = run(tmp_path, monkeypatch, {"nodes": [node("ag:a", status="provisional", cits=pointer)]})
    assert any("no citation is checked" in e for e in errs)


def test_disputed_needs_confidence_note(tmp_path, monkeypatch):
    one = [{"source": "statpearls", "locator": "x", **CHECKED}]
    n = node("ag:a", status="disputed", cits=one)
    assert any("confidence_note" in e for e in run(tmp_path, monkeypatch, {"nodes": [n]}))
    n["confidence_note"] = "Sources disagree."
    assert run(tmp_path, monkeypatch, {"nodes": [n]}) == []


def test_expert_review_must_be_human_and_counts_once(tmp_path, monkeypatch):
    sp = {"source": "statpearls", "locator": "x", **CHECKED}
    bad = {"source": "expert-nathan", "checked_on": "2026-12-15", "checked_by": "claude"}
    assert any("expert review" in e for e in run(tmp_path, monkeypatch, {"nodes": [node("ag:a", cits=[sp, bad])]}))
    good = {"source": "expert-nathan", "checked_on": "2026-12-15", "checked_by": "human:nathan"}
    assert run(tmp_path, monkeypatch, {"nodes": [node("ag:a", cits=[sp, good])]}) == []


def test_provisional_cannot_ship_onto_unverified_node(tmp_path, monkeypatch):
    one = [{"source": "statpearls", "locator": "x", **CHECKED}]
    doc = {"nodes": [node("ag:a"), node("ag:b", status="unverified", cits=[])],
           "edges": [{"type": "innervated_by", "from": "ag:a", "to": "ag:b", "status": "provisional", "citations": one}]}
    assert any("would not" in e for e in run(tmp_path, monkeypatch, doc))

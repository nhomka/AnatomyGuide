"""Machine-check every node's FMA, TA98 and Uberon cross-references.

Downloads (once, into .cache/) the FMA OWL/Turtle file and the Uberon basic OBO
release, then checks for each node:

  * the FMA id exists, and the node's name or a synonym equals the FMA
    preferred name or an FMA synonym (case-insensitive);
  * the TA98 code, if given, is attached to that FMA class;
  * the Uberon id exists and carries an xref to the same FMA id.

This is the check behind citations with checked_by: claude-machine.

    python tools/verify_xrefs.py           # uses .cache/, downloads if missing
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

from dataset import ROOT, Report, load

CACHE = ROOT / ".cache"
FMA_URL = "https://raw.githubusercontent.com/nicholsn/fma/master/fma.owl"
UBERON_URL = "https://github.com/obophenotype/uberon/releases/download/v2026-11-05/uberon-basic.obo"


def fetch(url: str, dest: Path) -> Path:
    if not dest.exists():
        CACHE.mkdir(exist_ok=True)
        print(f"downloading {url}")
        urllib.request.urlretrieve(url, dest)
    return dest


def uberon_index(path: Path) -> dict[str, dict]:
    out: dict[str, dict] = {}
    cur: dict | None = None
    for line in path.read_text(encoding="utf-8").splitlines():
        if line == "[Term]":
            cur = {"fma": []}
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
    return out


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.strip().lower())


def main() -> int:
    fma_owl = fetch(FMA_URL, CACHE / "fma.owl")
    fma_json = CACHE / "fma-index.json"
    if not fma_json.exists():
        subprocess.run([sys.executable, str(ROOT / "tools" / "fma_index.py"), str(fma_owl), str(fma_json)], check=True)
    fma = json.loads(fma_json.read_text(encoding="utf-8"))
    uberon = uberon_index(fetch(UBERON_URL, CACHE / "uberon-basic.obo"))

    report = Report()
    ds = load(report)
    checked = 0
    for nid, n in ds.nodes.items():
        x = n.get("xrefs", {})
        names = {norm(n["name"]), *(norm(s) for s in n.get("synonyms", []))}
        if "fma" in x:
            checked += 1
            rec = fma.get(x["fma"])
            if rec is None:
                report.err(nid, f"{x['fma']} not found in FMA")
            else:
                fnames = {norm(rec.get("name", "")), *(norm(s) for s in rec.get("synonyms", []))}
                if not names & fnames:
                    report.err(nid, f"name mismatch: node '{n['name']}' vs FMA '{rec.get('name')}' ({x['fma']})")
                if "ta98" in x and x["ta98"] not in rec.get("ta98", []):
                    report.err(nid, f"TA98 {x['ta98']} not attached to {x['fma']} (FMA has {rec.get('ta98')})")
        if "uberon" in x:
            u = uberon.get(x["uberon"])
            if u is None:
                report.err(nid, f"{x['uberon']} not found in Uberon")
            elif "fma" in x and x["fma"] not in u["fma"]:
                report.err(nid, f"{x['uberon']} ('{u.get('name')}') does not xref {x['fma']} (has {u['fma']})")
        if n["status"] == "verified" and n["kind"] in ("structure", "system", "region") and "fma" not in x:
            report.warn(nid, "verified anatomical node without an FMA xref")
    for e in report.errors:
        print("ERROR  ", e)
    for w in report.warnings:
        print("warning", w)
    print(f"checked {checked} FMA xrefs; {len(report.errors)} errors")
    return 1 if report.errors else 0


if __name__ == "__main__":
    sys.exit(main())

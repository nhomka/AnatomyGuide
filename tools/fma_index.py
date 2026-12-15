"""Build a compact JSON index from the FMA Turtle file.

The FMA (Foundational Model of Anatomy) is distributed as one large OWL/Turtle
file. Parsing it with an RDF library is slow, so this script does a line-based
pass that is enough for verification: for every FMA class it records the
preferred name, synonyms, TA (Terminologia Anatomica 1998) ID, and the
existential restrictions (part_of, branch_of, nerve_supply, ...) that point to
other FMA classes.

Usage:
    python tools/fma_index.py path/to/fma.owl  path/to/fma-index.json
"""
from __future__ import annotations

import json
import re
import sys

HEAD = re.compile(r"^:fma(\d+)\s*$")
STR = re.compile(r'"((?:[^"\\]|\\.)*)"')
RESTRICTION = re.compile(r"\[(.*?)\]", re.S)
PROP = re.compile(r"owl:onProperty\s+:([A-Za-z_]+)")
VAL = re.compile(r"owl:someValuesFrom\s+:fma(\d+)")


def strings(block: str, pred: str) -> list[str]:
    out: list[str] = []
    for m in re.finditer(rf"^\s*:{pred}\s+(.*?)\s*[;.]\s*$", block, re.M):
        out.extend(STR.findall(m.group(1)))
    return out


def parse_block(fid: str, block: str) -> dict:
    rec: dict = {"id": f"FMA:{fid}"}
    names = strings(block, "preferred_name")
    if names:
        rec["name"] = names[0]
    syn = strings(block, "synonym")
    if syn:
        rec["synonyms"] = syn
    ta = strings(block, "TA_ID")
    if ta:
        rec["ta98"] = ta
    rels: dict[str, list[str]] = {}
    for r in RESTRICTION.findall(block):
        p, v = PROP.search(r), VAL.search(r)
        if p and v:
            rels.setdefault(p.group(1), []).append(f"FMA:{v.group(1)}")
    sub = re.search(r"rdfs:subClassOf\s+:fma(\d+)", block)
    if sub:
        rels.setdefault("is_a", []).append(f"FMA:{sub.group(1)}")
    if rels:
        rec["rel"] = rels
    return rec


def add_axiom_ta_ids(src: str, index: dict[str, dict]) -> None:
    """TA98 codes sit on reified axioms ("[] ... :TA_ID ...; owl:annotatedSource :fmaN")."""
    block: list[str] = []
    inside = False
    with open(src, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            if line.startswith("[]"):
                inside, block = True, []
                continue
            if inside:
                block.append(line)
                if line.rstrip().endswith(" ."):
                    inside = False
                    text = "".join(block)
                    if ":TA_ID" not in text:
                        continue
                    srcm = re.search(r"owl:annotatedSource\s+:fma(\d+)", text)
                    if not srcm:
                        continue
                    rec = index.get(f"FMA:{srcm.group(1)}")
                    if rec is None:
                        continue
                    for code in strings(text, "TA_ID"):
                        rec.setdefault("ta98", [])
                        if code not in rec["ta98"]:
                            rec["ta98"].append(code)


def main(src: str, dst: str) -> None:
    index: dict[str, dict] = {}
    cur_id: str | None = None
    buf: list[str] = []
    in_long_string = False  # inside a multi-line """...""" literal
    with open(src, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            starts_long = in_long_string
            if line.count('"""') % 2 == 1:
                in_long_string = not in_long_string
            m = None if starts_long else HEAD.match(line)
            if m or (not starts_long and line and not line[0].isspace() and line.strip()):
                if cur_id is not None:
                    index[f"FMA:{cur_id}"] = parse_block(cur_id, "".join(buf))
                cur_id = m.group(1) if m else None
                buf = []
                continue
            if cur_id is not None:
                buf.append(line)
    if cur_id is not None:
        index[f"FMA:{cur_id}"] = parse_block(cur_id, "".join(buf))
    add_axiom_ta_ids(src, index)
    with open(dst, "w", encoding="utf-8") as out:
        json.dump(index, out, ensure_ascii=False)
    print(f"indexed {len(index)} FMA classes -> {dst}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

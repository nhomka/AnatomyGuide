"""Official names for every mesh, matched to the FMA by name.

For each source mesh (side and piece suffixes removed) this finds the FMA class whose
preferred name or synonym is the mesh name (also trying with or without " muscle"),
and records its FMA id, preferred name and the Latin Terminologia Anatomica 1998 name
(the FMA's non-English equivalent marked language "Latin", with its TA98 code).

The match is by name only and every entry is a candidate: it is used to show names and
to search, never to grade. A mesh whose name matches no FMA class, or more than one,
is left out rather than guessed.

Usage (from the repository root):
    python web/scripts/mesh-names.py path/to/fma.owl
Writes web/public/data/mesh-names.json.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import fma_index  # noqa: E402

FMA_SOURCE = {"repo": "nicholsn/fma", "path": "fma.owl", "note": "FMA OWL (Turtle); Latin names are its Terminologia Anatomica 1998 equivalents"}


def latin_names(src: str) -> dict[str, list[dict]]:
    """FMA id -> Latin TA98 names, read from the reified non-English_equivalent axioms."""
    out: dict[str, list[dict]] = {}
    block: list[str] = []
    inside = False
    with open(src, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            if line.startswith("[]"):
                inside, block = True, []
                continue
            if not inside:
                continue
            block.append(line)
            if not line.rstrip().endswith(" ."):
                continue
            inside = False
            text = "".join(block)
            if ':language "Latin"' not in text or "non-English_equivalent" not in text:
                continue
            s = re.search(r"owl:annotatedSource\s+:fma(\d+)", text)
            t = re.search(r'owl:annotatedTarget\s+"((?:[^"\\]|\\.)*)"', text)
            if not s or not t:
                continue
            rec = {"latin": t.group(1)}
            ta = fma_index.strings(text, "TA_ID")
            if ta:
                rec["ta98"] = ta[0]
            out.setdefault(f"FMA:{s.group(1)}", []).append(rec)
    return out


def base(mesh_id: str) -> str:
    return re.sub(r"\.(l|r)$", "", re.sub(r"#\d+$", "", mesh_id))


def key(s: str) -> str:
    return re.sub(r"\s+", " ", s.lower().replace("-", " ")).strip()


def main(src: str) -> None:
    tmp = Path("/tmp/fma-index.json")
    fma_index.main(src, str(tmp))
    index = json.loads(tmp.read_text())
    latin = latin_names(src)
    # Preferred names win over synonyms: the FMA sometimes files a generic synonym on a
    # sided class (e.g. "Thyrohyoid muscle" on "Left thyrohyoid").
    by_pref: dict[str, set[str]] = {}
    by_syn: dict[str, set[str]] = {}
    for fid, rec in index.items():
        if rec.get("name"):
            by_pref.setdefault(key(rec["name"]), set()).add(fid)
        for n in rec.get("synonyms", []):
            by_syn.setdefault(key(n), set()).add(fid)

    meshes = json.loads((ROOT / "web/public/models/head-neck/meshes.json").read_text())
    names: dict[str, dict] = {}
    skipped: dict[str, str] = {}
    for b in sorted({base(m["id"]) for m in meshes}):
        # Z-Anatomy adds numbering in brackets ("Abducens nerve (VI)", "Atlas (C1)") and
        # brackets a whole name for variants ("(Accessory parotid gland)").
        k = key(re.sub(r"\s*\([^)]*\)$", "", b).strip("()'") or b.strip("()"))
        k2 = re.sub(r"(es|s)$", "", k) if k.endswith(" muscles") else k
        tries = [k, f"{k} muscle", re.sub(r" muscles?$", "", k), k2, re.sub(r" bone$", "", k)]
        hit: set[str] = set()
        for table in (by_pref, by_syn):
            for t in tries:
                hit = table.get(t, set())
                if hit:
                    break
            if hit:
                break
        if len(hit) != 1:
            skipped[b] = "no FMA name match" if not hit else f"ambiguous: {', '.join(sorted(hit))}"
            continue
        fid = next(iter(hit))
        rec = index[fid]
        entry = {"fma": fid, "name": rec.get("name", b), "method": "name-exact", "status": "candidate"}
        # Prefer a Latin name that carries a TA98 code (FMA also lists bare forms such as "Nerve VI").
        lat = sorted(latin.get(fid, []), key=lambda x: "ta98" not in x)
        if lat:
            entry["latin"] = lat[0]["latin"]
            if "ta98" in lat[0]:
                entry["ta98"] = lat[0]["ta98"]
            others = sorted({x["latin"] for x in lat[1:]} - {lat[0]["latin"]})
            if others:
                entry["latin_alt"] = others
        names[b] = entry
    out = {
        "source": FMA_SOURCE,
        "note": "Matched by name only; candidate labels for display and search, never graded.",
        "names": names,
        "unmatched": skipped,
    }
    dst = ROOT / "web/public/data/mesh-names.json"
    dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    with_latin = sum(1 for e in names.values() if "latin" in e)
    print(f"{len(names)} of {len(names) + len(skipped)} mesh names matched to the FMA, {with_latin} with a Latin TA98 name -> {dst}")


if __name__ == "__main__":
    main(sys.argv[1])

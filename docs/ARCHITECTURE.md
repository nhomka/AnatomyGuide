# AnatomyGuide: Architecture

Status: **draft for Nathan's review** (2026-12-15). Read with [PLAN.md](PLAN.md).
Facts about third-party sources were checked on 2026-12-15 and are linked in
[§11 Sources](#11-sources-checked-for-this-document); recheck before relying on them.

---

## 1. Overview

```
            ┌───────────────── build time (repo + CI) ─────────────────┐
 data/*.yaml ──► tools/build.py ──► dist/graph.json  (no unverified items)
                                         │
 Z-Anatomy .blend ─┐                     │
 BodyParts3D OBJ ──┴► tools/assets/ ──► assets/<region>/<layer>.glb
                       (convert, compress, split)    + assets/mesh-map.json
            └──────────────────────────────────────────────────────────┘
                                         │  static files (CDN)
                                         ▼
            ┌──────────────────────── browser ─────────────────────────┐
            │  Graph store ◄── graph.json        3D viewer ◄── *.glb   │
            │      │                                 ▲                 │
            │      ▼                                 │ highlight/zoom  │
            │  Study engine (question generators) ───┘                 │
            │      │                                                   │
            │      ▼                                                   │
            │  Scheduler (FSRS) ──► IndexedDB (progress, reviews)      │
            └──────────────────────────────────────────────────────────┘
```

Everything is static. There is no server in v1: the dataset and 3D assets are built in
the repo, published as files, and the app runs entirely in the browser. That keeps
hosting near free, makes the app work offline, and means the only "database" of facts
is the reviewed dataset in git.

---

## 2. Decision D1: web app vs desktop

**Recommendation: web app, installable as a PWA. Desktop only if needed later.**

How heavy is it?
- BodyParts3D's whole-body meshes are about 200 MB as zipped OBJ even at its "99%
  reduced" resolution. Z-Anatomy is larger (it adds structures).
- Converted to glTF with meshopt or Draco compression, geometry typically shrinks
  several-fold. The plan does not depend on an exact ratio: the model is split into
  **chunks by region × layer** and only what you are viewing is downloaded.
- A head and neck study session needs a handful of chunks (bones, muscles, nerves,
  arteries, veins, glands), likely tens of MB in total, cached after first load.

Browsers render scenes like this comfortably with WebGL2 (and WebGPU where available).
The heavy work, mesh conversion and simplification, happens at build time, not in the
browser.

| Option | Pros | Cons |
|---|---|---|
| **Web / PWA** (recommended) | Nothing to install; works on any machine and tablets; one deploy; offline via service worker | First load of a region downloads assets; browser storage can be cleared (mitigated by export) |
| Desktop (Tauri, same web code) | All assets local; no hosting | Installers, updates, code signing; no tablet use |
| Desktop (Unity / native) | Best raw rendering | Separate codebase, slow iteration, much harder for you to review |

Tauri wraps the same web app, so choosing web now does not rule out desktop later.

---

## 3. Decision D2: stack

| Concern | Choice | Why | Alternatives |
|---|---|---|---|
| Language | **TypeScript** | Types catch data-contract errors at build time | JavaScript |
| UI | **React** | Largest ecosystem; pairs with react-three-fiber | Svelte, Vue |
| 3D | **three.js via react-three-fiber + drei** | Mature, glTF-first, good picking/outline helpers | Babylon.js (also good; more batteries, smaller React story) |
| Build | **Vite** | Fast, simple static output | Next.js (server features not needed) |
| State | **Zustand** | Small, no boilerplate | Redux Toolkit |
| Search | **MiniSearch** (in-browser full-text, fuzzy) | Names + synonyms + eponyms, typo tolerant | FlexSearch, Fuse.js |
| SRS | **ts-fsrs** (FSRS algorithm) | Modern scheduler used by Anki; well maintained | SM-2 |
| Storage | **IndexedDB via Dexie** | Durable, large, queryable | localStorage (too small) |
| Tests | **Vitest** (unit), **Playwright** (smoke) | Standard for Vite | Jest |
| Asset tools | **Blender (headless, Python)** for Z-Anatomy export; **glTF-Transform** for compress/split | Z-Anatomy ships as a .blend; glTF-Transform is the standard glTF optimizer | obj2gltf, Assimp |
| Data tools | **Python** (dataset workstream's `tools/build.py`) | Fine for YAML → JSON + validation | Node |

---

## 4. Data contract (app ← dataset)

The dataset's own docs are the authority for this contract, and this section
deliberately does not restate their field lists, so the two can't drift:
[PR 2](https://github.com/nhomka/AnatomyGuide/pull/2), `docs/schema.md`,
`schema/dataset.schema.json` and `tools/build.py` (which defines the `dist/graph.json`
format).

What the app relies on, in summary:
- The app loads `dist/graph.json` (format_version 2). It holds nodes, edges and
  attributes whose status is verified, provisional or disputed. Each carries a
  `confidence` level (`high`, `moderate` or `contested`) and may carry a
  `confidence_note`, a caveat written for the learner (always present on disputed
  items). **Unverified items never ship.** The `--include-unverified` build is for
  review tooling and is never deployed.
- The loader checks `format_version` and refuses to run on a version it doesn't
  know, so a contract change fails loudly instead of being misread.
- **How the app uses confidence:**
  - **Always visible.** Every fact in the info panel, every answer reveal and every
    "Sources" popover shows a confidence badge. Moderate and contested facts also
    show the caveat note inline, not hidden behind a click.
  - **Study filter.** A setting chooses which facts can become questions: "High only",
    "High + moderate" (default), or "All". Contested facts are never graded as right
    or wrong by default. They appear in answer reveals as "also reported (contested)"
    with the caveat note.
  - **Partial-credit lists** (for example "branches of the ECA") grade only against
    the items the filter allows. Contested items you name are shown as "contested",
    not marked wrong.
  - Progress is tracked per card. If a fact's confidence drops after a dataset update,
    cards that depend on it are suspended, not deleted.
- Node ids are stable project slugs (`ag:...`), not FMA IDs. The mesh map joins on
  `nodes[].xrefs.fma`.
- Each edge is stored in **one direction only**, and reads as a sentence: *from* `type`
  *to*. For example, `innervated_by` goes from a structure to a nerve. The app derives the
  inverses ("has part", "innervates", "branches") in its graph store. Question
  generators use those derived indexes, for example "what does CN XII innervate?".
- Edge `qualifiers` (for example `{component: motor}`) are shown in the info panel and
  used to word questions. They are never dropped silently.

**App-owned file:** `assets/mesh-map.json`, keyed by mesh id:

```json
{
  "BP3D:FJ1234|ZA:Hypoglossal_nerve.l": {
    "fma": "FMA:xxxxx",
    "node": "ag:hypoglossal_nerve",
    "side": "left",
    "layer": "nerves",
    "region": "head-neck",
    "chunk": "head-neck/nerves.glb",
    "mapping_status": "verified",
    "mapping_method": "fma-id | ta2 | name | manual",
    "reviewed_by": "nathan",
    "reviewed_on": "2026-12-20"
  }
}
```

(Values above are placeholders showing shape, not data.) The join is mesh → FMA ID or
TA2 → `xrefs.fma` (or `xrefs.ta2`) on a graph node. A mesh with `mapping_status` other than `verified` is
drawn on the model as context but **never used as a question or answer**.

**Contract tests** (in CI): every `node` in the mesh map exists in `graph.json`; every
`chunk` exists; no question generator reads a field outside this contract.

---

## 5. Decision D3: 3D model source

| Source | License (as published) | What it has | Join to graph | Verdict |
|---|---|---|---|---|
| **BodyParts3D** (DBCLS, Japan) | CC BY 4.0 on the current license page (updated 2025-02-27); older releases were CC BY-SA 2.1 JP | Whole adult male from one MRI volunteer; OBJ meshes per "element" organ, named by ID with FMA IDs; is-a and part-of trees; left/right entries for many paired structures | **Direct, by FMA ID** | Base for FMA IDs and trees. The current parts list appears to have **no cranial nerves** (to be confirmed on download). |
| **Z-Anatomy** | CC BY-SA 4.0 | Blender template derived from BodyParts3D plus added/adapted models, including a "Cranial Nerves and Foramina" model (Univ. of Dundee, CC BY 4.0); includes a TA2 CSV. Definitions rely on Wikipedia (we will **not** use its text). | By TA2/name, cross-checked with BodyParts3D FMA IDs | **Primary mesh set**, mainly because of head and neck nerves |
| **Open3DModel** (Leiden, Utrecht, Maastricht, KU Leuven) | CC BY-SA (some textures CC BY-NC-SA) | Remeshed and remodelled Z-Anatomy derivative; skeleton and limbs finished; non-skeletal head and neck planned for 2025–2026, not published as of this check | By name | **Watch.** Swap in region by region when its head and neck ships; same lineage makes mapping reuse likely. |
| SPL/Open Anatomy head and neck atlas | 3D Slicer license | CT-based segmentations (bones, neck muscles, vessels, glands); no nerves listed | Manual | Reference for checking mesh positions only |
| Commercial (e.g. Zygote, TurboSquid packs) | Paid, restrictive redistribution | High quality | Manual | Not needed now; revisit if gaps hurt |

**Accuracy caveats on any mesh source:**
- A mesh is one person's anatomy, simplified. We teach "typical" anatomy and note
  variants as text facts.
- Labels in open models can be wrong. That is why every mesh link carries its own
  `mapping_status` and Nathan reviews head and neck labels from a thumbnail sheet.
- Small structures (chorda tympani, otic ganglion, many small branches) may not exist
  as meshes. Those remain in text-based drills and are listed in a gap report.

**Licensing consequence:** Z-Anatomy is share-alike, so the exported meshes we publish
must stay CC BY-SA 4.0 with attribution. Keeping assets in `assets/` with their own
`LICENSE-ASSETS.md` and an in-app attribution page keeps the app code's license
separate. (This is the common reading of CC BY-SA for separate files; it is not legal
advice.)

---

## 6. 3D asset pipeline

```
tools/assets/
  fetch.py         download pinned releases, record checksums in assets/SOURCES.lock
  export_blend.py  headless Blender: export each Z-Anatomy object to glTF with its name
  match.py         mesh → FMA/TA2 → graph node; writes mesh-map.json (status: unverified)
  chunk.mjs        glTF-Transform: merge by region × layer, dedupe, weld, simplify
                   small parts conservatively, meshopt-compress, name nodes by mesh id
  review_sheet.py  render a thumbnail per mesh (Blender) → review/mesh-sheet.html
  gap_report.py    graph nodes without meshes, meshes without nodes
```

- Pinned source versions and checksums so builds are reproducible.
- Layers: `skin, bones, cartilage, joints/ligaments, muscles, arteries, veins,
  lymphatics, nerves, organs, glands, brain`. Regions: `head-neck, thorax, abdomen,
  pelvis, back, upper-limb, lower-limb`.
- Each glTF node is named by mesh id, so a click maps straight to the mesh map.
- Chunk target: ≤ 10 MB compressed per chunk (and always under the 25 MiB per-file
  limit of Cloudflare Pages if assets are served there).
- **Environment note:** the BodyParts3D download host is blocked from Claude's cloud
  environment right now, so the pipeline will run either after that host is allowed or
  on your PC via a remote session.

---

## 7. Viewer

- Scene loads the chunks for the active region and enabled layers; others load on
  demand and are cached by the service worker.
- **Layer controls:** toggle, opacity slider ("x-ray" outer layers), isolate selection,
  hide selection, reset.
- **Picking:** raycast → glTF node name → mesh map → graph node. Hover shows the name
  only if not in a quiz.
- **Highlight:** emissive tint + screen-space outline; other meshes fade.
- **Zoom-to-structure:** camera fits the structure's bounding box; if it is very small,
  zoom further and show a context breadcrumb (e.g. `Head & neck › Nerves › Cranial
  nerves`) and optionally dim everything but its region.
- **Info panel:** rendered from the graph: names and synonyms, systems, part-of chain,
  parts, supply/drainage/innervation, passes through, pathologies, physiology, each line
  with a citation popover.
- Performance budget: 60 fps on a mid-range laptop with a full head and neck scene;
  frustum culling, merged static geometry per layer, instancing where shapes repeat.

---

## 8. Study engine

### Cards and question generators

A **card** is `(node, question_type)`. Question types are generated from the graph by
small, tested templates. Nothing is hand-written in the app.

| Mode | Prompt | Answer | Needs |
|---|---|---|---|
| Locate | "Click the {name}." | Mesh click | verified mesh link |
| Identify | Highlighted mesh (auto-zoom, context breadcrumb) | Typed name | verified mesh link |
| Systems | "Which systems is {name} part of?" | Multi-answer | `member_of_system` edges |
| Parts | "List the {branches / tributaries / contents} of {name}." | Multi-answer; model lights each correct item | `branch_of`, `tributary_of`, `passes_through` |
| Supply | "Innervation / arterial supply / venous / lymphatic drainage of {name}?" | Multi-answer | corresponding edges |
| Pathology | "Name conditions affecting {name}" / lesion vignette → structure | Multi-answer or typed | `affects` edges (contested excluded by default) |
| Physiology | "{name}: function?" | Typed / multiple choice | `has_function`, `related_physiology` |

The Identify mode flows straight into follow-ups (Systems → Parts → Supply →
Pathology) for the same structure, which is the "highlight it, then list everything
about it" loop you described.

### Answer checking
- Normalize (case, punctuation, "n." → "nerve", Roman numerals ↔ "CN XII").
- Accept the preferred name, cited synonyms, and eponyms (configurable).
- Fuzzy match with a small edit-distance threshold; near misses are shown as "Did you
  mean …?" rather than silently accepted.
- Multi-answer questions grade per item (partial credit) and show what was missed,
  with sources.

### Scheduling (D4)
- FSRS via `ts-fsrs`. Each card has its own memory state; grades come from correctness
  and response time (with a manual override: Again / Hard / Good / Easy).
- Decks are filters over the graph: region, system, mode, "high-yield only".
- Weak-area view: retention by system and region.

### Storage (D5)
- IndexedDB (Dexie): cards, review log, settings, error reports.
- Export/import a JSON file so progress survives a cleared browser or a new machine.
- Cards reference node ids, so dataset updates keep progress; removed nodes retire
  their cards.

---

## 9. Hosting and cost

| Item | Choice | Cost for personal use |
|---|---|---|
| App + graph.json | Cloudflare Pages (static) | Free tier: 500 builds/month, 20,000 files, 25 MiB max per file |
| 3D chunks | Same Pages site if each chunk < 25 MiB; otherwise Cloudflare R2 | R2 charges no egress fees; small storage is within or near its free tier |
| CI | GitHub Actions | Free tier is ample for a private repo of this size |
| Domain | Optional | ~$10–15/year if wanted |

Expected cost: **$0/month** for personal use. GitHub Pages and Netlify are equivalent
alternatives. If the site should stay private, Cloudflare Access can put it behind
your login at no cost for a single user.

---

## 10. Repository layout

```
AnatomyGuide/
  docs/              PLAN.md, ARCHITECTURE.md, decisions/ (one ADR per decision)
  schema/            dataset.schema.json               (dataset workstream)
  data/              hand-edited YAML by topic         (dataset workstream)
  tools/build.py     YAML → dist/graph.json            (dataset workstream)
  tools/assets/      3D pipeline (§6)
  assets/            built .glb chunks, mesh-map.json, SOURCES.lock, LICENSE-ASSETS.md
  review/            generated review reports and mesh thumbnail sheets
  app/               Vite + React + three.js app
    src/graph/       graph loader, indexes, contract types
    src/viewer/      scene, layers, picking, camera
    src/study/       generators, answer checking, sessions
    src/srs/         FSRS wrapper, storage
```

Large binaries (`assets/*.glb`, source downloads) go in Git LFS or are built in CI
and uploaded to hosting, not committed directly. Decision to make once sizes are known.

---

## 11. Sources checked for this document

- BodyParts3D license page: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html
- BodyParts3D README (latest release, files and sizes): https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/README_e.html
- BodyParts3D parts lists: https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/partof_parts_list_e.txt
- Z-Anatomy models repository: https://github.com/Z-Anatomy/Models-of-human-anatomy
- Z-Anatomy Blender file repository: https://github.com/Z-Anatomy/The-blend
- Open3DModel project: https://anatomytool.org/node/63904 and https://anatomytool.org/node/63903
- Dundee cranial nerves model: https://sketchfab.com/3d-models/cranial-nerves-and-foramina-a9358ee7a6dd4ea18a3622114405a4c7
- SPL head and neck atlas: https://openanatomy.org/atlas-pages/atlas-spl-head-and-neck.html
- Cloudflare Pages limits: https://developers.cloudflare.com/pages/platform/limits/
- Cloudflare R2: https://www.cloudflare.com/developer-platform/r2/
- ts-fsrs: https://github.com/open-spaced-repetition/ts-fsrs

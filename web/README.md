# Head and neck prototype (web)

A proof of concept: a 3D head and neck model you can click, an info panel built from the
dataset (`dist/graph.json`) with confidence badges, and a "find the structure" quiz.

## Run it (Windows, macOS or Linux)

Needs Node.js 22 or newer (https://nodejs.org, the LTS installer is fine).

```sh
cd web
npm install
npm run dev
```

Then open http://localhost:5173. Everything the page needs (dataset snapshot, mesh map,
3D models) is committed, so no Python and no downloads are needed to run it.

## What it shows

- **Explore:** click a structure or search for it. The panel lists its names, confidence,
  attributes, relations (both directions), sources, and how its mesh was matched.
- **Find the structure:** "Click the hypoglossal nerve". Either side counts. Clicking a
  branch or part of the target (by `branch_of` / `part_of` in the dataset) also counts.
  The filter chooses which confidence levels can be asked (default high + moderate).
- **Layers and groups:** each layer is solid, ghost (see-through and not clickable) or
  hidden, and opens into groups (`scripts/mesh-groups.json`, navigation only).
  Alt/Shift-click hides a structure; the hidden list unhides them one at a time.
- **Study views:** presets such as the interior cranial base (with a cut-away plane),
  orbit, mastication, facial nerve, tongue, brainstem and neck (`src/presets.ts`).
- **Nerve pieces:** the source draws each nerve as one object made of several separate
  tubes. `npm run assets` splits cranial nerves into those pieces (numbered by size) so each
  can be clicked. Pieces get names only from `public/data/part-labels.json`, which starts
  empty; the app lets a reviewer name pieces locally and copy the labels out.

## Where the data comes from

| File | Made by | Notes |
|---|---|---|
| `public/data/graph.json` | `npm run data` (runs `tools/build.py`, needs Python) | Snapshot of the dataset |
| `public/models/head-neck/*.glb` | `npm run assets` | Z-Anatomy head and neck subset, see `LICENSE-ASSETS.md` there |
| `public/data/mesh-map.json` | `npm run assets` | Mesh name → dataset node |
| `public/data/mesh-gaps.json` | `npm run assets` | Dataset structures with no mesh |
| `scripts/mesh-parts.json` | by hand | Structures drawn as the union of named part meshes |

**Mesh mapping rule.** A mesh is linked to a dataset node only by name: the exact name or
a synonym, the same name plus "muscle", or the hand-written parts table. Every link is
`mapping_status: "candidate"` until it is reviewed on the model. Nothing is matched by
position or guesswork; unmatched structures go to the gap list.

## Checks

```sh
npm run check   # type check + unit and contract tests
npm run build   # static site in dist/ (works from any folder or static host)
```

## Latin and official names

`public/data/mesh-names.json` gives each mesh its FMA name, FMA id and Latin
Terminologia Anatomica 1998 name, read from the FMA OWL file
(github.com/nicholsn/fma). Matching is by name only, so every entry is a
candidate, used for display and search and never graded. Rebuild with:

    curl -L -o /tmp/fma.owl https://raw.githubusercontent.com/nicholsn/fma/master/fma.owl
    python scripts/mesh-names.py /tmp/fma.owl

## Whole body

`npm run assets` also writes `public/models/body/*.glb`: every Z-Anatomy mesh outside the head and neck set, one file per source layer. They load only when "Whole body" is ticked, or when the structure on show has a mesh there (`BodyLoader` in `src/Viewer.tsx`). Body meshes are grouped by rough region (`regionOf` in the extractor; navigation only), and body fasciae and sheaths are filed under the ligaments layer so they don't cover the muscles. Nodes from the whole-body dataset batches (`data/body/{thorax,abdomen,kidney-pelvis,upper-limb,lower-limb,back-trunk}.yaml`) never pull their meshes into the head and neck set. Without "Whole body", Find and Identify ask only structures with a head and neck mesh, unless a study topic is chosen.

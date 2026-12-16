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
- **Layers:** each layer is solid, ghost (see-through and not clickable) or hidden.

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

# AnatomyGuide: Project Plan

Status: **draft for Nathan's review** (2026-12-15). Everything here is a proposal; the
sections marked **Decision** are the places where your call changes the direction.

Companion docs:
- [ARCHITECTURE.md](ARCHITECTURE.md): stack, data flow, 3D pipeline, study engine, hosting.
- Dataset schema and content: owned by the dataset workstream (`schema/`, `data/`, `tools/build.py`).

---

## 1. What we are building

A web study tool for human anatomy and physiology at USMLE Step 1 / COMLEX Level 1
depth, built on two things:

1. **A verified knowledge graph.** Every structure, system, region, pathology and
   physiology concept is a node; every relationship (part of, innervated by, arterial
   supply, passes through, associated pathology, ...) is a typed edge. Every node
   attribute and every edge carries citations and a verification status.
2. **A layered 3D model** of the body whose meshes are joined to graph nodes, so the
   app can ask "where is X?", highlight a structure and ask "what is this?", and then
   drill outward along the graph: its systems, its parts, its supply, its pathologies.

### Scope

| Area | Depth | Notes |
|---|---|---|
| Head and neck | **Deep** (board level and beyond) | Your strongest area, so the best place to prove accuracy and the review loop. |
| Rest of the body | **Shallow** | Systems, regions, major organs, bones, major muscles/vessels/nerves, so the model and study modes work everywhere. |
| Physiology | Included, lighter | Nodes of kind `physiology` linked to structures (e.g. CN X → parasympathetic control of heart rate). Anatomy leads early. |
| Pathology | Included, slowest to verify | Linked with `affects` edges; only included once cited by two sources. |

### Non-goals (for now)

- Not a replacement for a textbook: the app shows short facts with citations, not prose.
- No user accounts, social features, or content authoring UI in v1.
- No mobile app. The web app should work on a tablet; phones are best effort.
- No histology, radiology images or embryology in v1 (good later candidates).

---

## 2. Principles

1. **Accuracy beats coverage.** A missing fact is acceptable; a wrong fact is not. The app
   never shows unverified items; they exist only in review tooling. Items that ship
   carry a `confidence` level (high, moderate, contested) and sometimes a caveat note,
   and the app always shows both (see ARCHITECTURE.md §4).
2. **The app never invents anatomy.** All facts, names, synonyms and relationships come
   from the dataset. Question text is generated from templates over shipped edges, so
   the app cannot state anything the dataset does not.
3. **The 3D model is data too.** A mesh labelled "hypoglossal nerve" is a factual claim.
   Each mesh-to-node link gets its own verification status (see §4, Phase 2).
4. **Every fact is traceable.** Any answer screen can show "Sources" for the facts it used.
5. **You review; Claude builds.** Each phase ends in a PR with a review checklist written
   for a reviewer who reads carefully but does not want to run code.

---

## 3. Key decisions for you

These are summarized here; reasoning and alternatives are in ARCHITECTURE.md.

| # | Decision | Recommendation | Main alternative |
|---|---|---|---|
| D1 | Web vs desktop | **Web app (installable PWA)**, static hosting, no backend in v1 | Desktop via Tauri, reusing the same web code, if asset size becomes a problem |
| D2 | Frontend stack | **TypeScript + React + three.js (react-three-fiber) + Vite** | Babylon.js; Svelte; Unity WebGL (rejected: heavy, slow to iterate) |
| D3 | 3D model source | **Z-Anatomy as the primary mesh set** (it is built on BodyParts3D and adds cranial nerves, which BodyParts3D appears to lack), joined to the graph via BodyParts3D's FMA IDs and TA2 names | BodyParts3D alone (FMA-named, but likely no cranial nerves); Open3DModel (better meshes, head and neck not released yet); commercial models |
| D4 | Study scheduling | **FSRS spaced repetition**, cards = (structure × question type) | SM-2 (Anki classic); no SRS, just random drills |
| D5 | Progress storage | **Local in the browser (IndexedDB)** with export/import | Accounts + cloud sync (Supabase) later |
| D6 | Answer input | **Typed answers with synonym/fuzzy matching**, plus multiple choice as an easier mode | Multiple choice only (easier to build, weaker recall practice) |
| D7 | Content license of the app | Assets **CC BY-SA** (required by Z-Anatomy), app code your choice (suggest MIT) | Keep everything private / all rights reserved (possible, but the 3D assets stay share-alike if published) |

---

## 4. Roadmap

Rough durations assume Claude implements and you review; review turnaround dominates.

### Phase 0: Foundations (this PR)
- Plan, architecture, decision log.
- Repo layout agreed with the dataset workstream.
- **Exit:** you approve or amend D1–D7.

### Phase 1: Dataset v0 (dataset workstream, in parallel)
- Schema (`schema/dataset.schema.json`), validator, build to `dist/graph.json`.
- Head and neck seed: cranial nerves I–XII (course, foramina, branches, motor/sensory
  targets, lesion findings), skull bones and foramina, muscles of mastication and facial
  expression, tongue, pharynx, larynx, suprahyoid/infrahyoid muscles, external carotid
  branches, internal jugular tributaries, salivary and thyroid/parathyroid glands,
  cervical plexus, sympathetic trunk/ganglia, triangles of the neck.
- Whole-body skeleton: organ systems, regions, major organs and bones.
- **Exit:** you spot-check a sample (e.g. 30 random facts with their citations).

### Phase 2: 3D asset pipeline
- Download Z-Anatomy (Blender source, CC BY-SA 4.0) and BodyParts3D (FMA-named OBJ
  meshes, used for the FMA join), and confirm which head and neck structures each has.
- Convert to glTF, compress (meshopt), split into chunks by **layer × region**
  (e.g. `head-neck/nerves.glb`).
- Build `assets/mesh-map.json`: mesh id → FMA ID → graph node, with layer, region and a
  **mapping verification status**.
- Generate a **mesh review sheet**: for each head and neck mesh, a rendered thumbnail
  with its label, so you can confirm labels quickly without running anything.
- Gap report: graph nodes that have no mesh (e.g. small nerves such as the chorda
  tympani are likely absent) and meshes with no graph node.
- **Exit:** head and neck mesh labels reviewed; gap list accepted.

### Phase 3: Viewer MVP
- Load layers on demand; toggle systems (skeletal, muscular, nervous, arterial, venous,
  lymphatic, organs, skin); transparency ("x-ray") for outer layers; isolate a structure.
- Click a structure → info panel built from the graph: name, synonyms, systems, parent
  and child structures, supply, innervation, related pathology, with sources.
- Search by name or synonym → fly the camera to the structure.
- **Exit:** you can explore head and neck and every panel fact links to a source.

### Phase 4: Study modes
1. **Locate:** "Click the hypoglossal nerve." Scored by mesh hit; near misses show the
   correct structure.
2. **Identify:** a structure is highlighted (camera auto-zooms if small, other layers
   fade, a breadcrumb shows its system and region); type its name.
3. **Relationship recall:** after identifying, follow-up prompts generated from shipped
   edges (contested ones excluded by default): "Which systems is it part of?", "What does it innervate?", "Which foramen?",
   "Name associated pathologies." Multi-answer recall with partial credit.
4. **Parts recall (inverse):** "List the branches of the external carotid artery" or
   "Name the contents of the jugular foramen"; the model highlights each answer as you
   get it.
5. **Lesion/clinical mode (later in phase):** "Tongue deviates to the left on
   protrusion: which nerve, which side?" Only from shipped pathology edges, contested ones excluded.
- **Exit:** each mode runs on head and neck; question generators have tests showing
  they never use unverified edges and respect the confidence filter.

### Phase 5: Spaced repetition and progress
- FSRS scheduling per card, review queue, daily goal, weak-area view by system/region.
- Local storage with export/import file (no data loss if browser storage is cleared).

### Phase 6: Breadth
- Extend dataset depth region by region (suggested order: thorax, upper limb, abdomen,
  neuroanatomy, pelvis, lower limb, back), physiology and pathology depth.
- Each region repeats: dataset → mesh mapping review → study modes enabled.

### Phase 7: Polish and optional extras
- Offline mode (PWA caching of chosen regions), keyboard-first study flow, accessibility.
- Optional: accounts and sync, a desktop build via Tauri, custom decks, image-based
  questions.

---

## 5. How accuracy is enforced end to end

| Layer | Mechanism |
|---|---|
| Dataset | ≥2 independent citations per fact (primary texts preferred: Gray's, Netter, Moore, First Aid; open references allowed: FMA, TA2, StatPearls, OpenStax). Unverifiable → `status: flagged`, never shipped. |
| Build | Schema validation; build fails on dangling references, missing citations, or duplicate names. `graph.json` excludes unverified items; everything shipped carries a confidence level. |
| 3D mapping | Separate verification status per mesh link; Locate/Identify modes only use meshes whose link is verified by review. |
| App | Question generators read only from `graph.json` + verified mesh map, and skip contested items by default. Confidence badges and caveat notes are always shown. Unit tests assert this. Every answer shows its sources. |
| Feedback | A "Report an error" button on every fact writes a local report you can export; corrections flow back through dataset PRs. |

---

## 6. Review workflow for you

- Every PR has a **Review checklist** section: what changed, what to spot-check, what
  was deliberately left out.
- Dataset PRs come with a generated **review report** (Markdown) listing new facts with
  citations so you can read instead of parsing YAML.
- 3D mapping PRs come with a **thumbnail sheet** (image grid with labels).
- Copies of plan/architecture docs and review reports are kept in your local folder
  `C:\Source\Claude Code Projects\Anatomy Guide\`.

---

## 7. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Free 3D models lack small structures (nerve branches, small vessels, ganglia) | Some facts can't be shown on the model | Text-only drills for those; gap list; consider Z-Anatomy/Open3DModel or custom modelling later |
| Mesh labels in open models are wrong or ambiguous | Wrong "Locate" answers | Mapping review sheet; only verified links used |
| Single-donor geometry (BodyParts3D is one adult male) | Variants (e.g. aberrant vessels) not represented | Note "typical anatomy"; variants as text facts |
| Model download size | Slow first load | Chunk by layer × region, compress, lazy load, cache offline |
| Pathology verification is slow | Clinical mode thin early | Ship anatomy first; pathology grows over time |
| License obligations (CC BY / CC BY-SA) | Must attribute; share-alike on derived meshes | Attribution page; keep assets in their own folder/license |
| Board-relevance drift (facts beyond what is tested) | Study time wasted | Optional `high_yield` tag on facts, cited to First Aid where possible |

---

## 8. Open questions for you

1. Typed answers or multiple choice as the default? (Recommendation: typed, with
   multiple choice as a "warm-up" setting.)
2. Should the app be publicly reachable (anyone with the link) or private to you?
   Affects hosting and the license page, not the architecture.
3. Laterality: should questions distinguish left vs right structures (e.g. "left
   hypoglossal nerve")? BodyParts3D names many paired structures separately
   (e.g. left/right kidney), so the model supports it.
4. Eponyms and Latin/TA names: accept as correct answers, or only the English preferred
   name?
5. Any resources you already use (Anki decks, First Aid edition) that we should align
   terminology to?

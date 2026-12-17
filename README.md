# AnatomyGuide

A study tool for human anatomy and physiology at USMLE/COMLEX depth, built around a
verified, cited anatomy graph and a layered 3D model.

Work is in progress: see open pull requests.

## Dataset

The anatomy knowledge graph lives in `data/` as hand-reviewed YAML. Every fact
carries citations and a confidence level (high, moderate, contested); nothing without a checked source reaches
the app. Start with:

- [docs/verification.md](docs/verification.md): what "verified" means and how to review
- [docs/schema.md](docs/schema.md): nodes, edges, and attribute vocabulary
- `data/sources.yaml`: every source a citation may name

```sh
pip install -r requirements.txt
python tools/validate.py --warnings   # schema, references, citation rule
python tools/build.py                 # dist/graph.json + dist/review-queue.json
python tools/verify_xrefs.py          # FMA / TA98 / Uberon id check (downloads ~110 MB once)
python -m pytest -q tests
```

## Prototype app

`web/` holds a head and neck proof of concept: a clickable 3D model, an info panel built
from the dataset, and a "find the structure" quiz. See [web/README.md](web/README.md):

```sh
cd web && npm install && npm run dev
```

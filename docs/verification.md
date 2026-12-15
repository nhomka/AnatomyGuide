# How the dataset is verified

Accuracy is the top priority for AnatomyGuide. This page explains what
"verified" means for a datapoint, what Claude can and cannot check, and how a
human review fits in. Please review it before the content batches.

## The rule

A node, edge or attribute may carry `status: verified` only when it has
**at least two citations that someone actually checked, from two independent
sources**. `tools/validate.py` enforces this in CI, so a pull request that
breaks the rule cannot pass.

- **Ontologies are not enough for most facts.** FMA + Uberon may verify a
  node's identity and coarse containment (`part_of`, `member_of_system`,
  `located_in`). Every other edge (innervation, blood supply, passes through,
  branch of...) and every attribute also needs a checked **text** source
  (textbook or review article). Uberon was partly seeded from the FMA, so the
  two are not fully independent for detailed relations.
- **Checked** means the citation has `checked_on` (a date) and `checked_by`
  (who checked). A citation without them is a *pointer*: it says where a
  reader can look, and it does not count toward the rule.
- **Independent** means a different `independence_group` in
  `data/sources.yaml`. Two StatPearls articles count once. An ontology copied
  from another would share its group.
- Anything that does not meet the rule is `unverified` (not yet confirmed) or
  `disputed` (checked sources disagree). Both are **left out of the app build**
  (`dist/graph.json`) and listed in `dist/review-queue.json` with a
  `review_note` that says what to check.

The app only ever sees verified items. There is no "probably right" tier.

## What each source can verify

| Source | Access | Used to verify |
|---|---|---|
| FMA (Foundational Model of Anatomy) | open, downloaded | That a structure exists, its preferred name and synonyms, its FMA id, its TA98 code. Its relations (part of, branch of, nerve supply) count as one source but **never alone**: the FMA has known relation errors. |
| Uberon | open, downloaded | Independent cross-check of the FMA id (Uberon's own FMA mapping) |
| StatPearls (NCBI Bookshelf) | open, read online | Anatomy facts, clinical correlates, pathologies |
| OpenStax Anatomy & Physiology 2e | open, read online | Foundation-level anatomy and physiology |
| Gray's, Moore, Netter, First Aid | **paywalled** | Pointers only, until a human checks them |

### Identity checks are scripted

`tools/verify_xrefs.py` downloads the FMA and Uberon and confirms, for every
node, that the FMA id exists, that our name matches FMA's preferred name or a
synonym, that the TA98 code belongs to that FMA class, and that Uberon maps to
the same FMA id. Citations from that check say `checked_by: claude-machine`,
and anyone can re-run it. A separate CI job runs it on every pull request.

### Fact checks are read, not recalled

For a relation (for example "the hypoglossal nerve passes through the
hypoglossal canal") Claude opens the open source, finds the statement, and
records the article and section as the `locator`. Claude does **not** mark a
fact checked from memory. Pages are read through a fetch tool that extracts
the relevant passages; that extraction is itself done by a model, so the
locator is precise enough for a human to spot-check quickly.

## Primary texts and honesty about them

Nathan prefers Gray's, Moore, Netter and First Aid. Claude cannot open them,
so every citation to them is a pointer (`checked_on: null`) with a
chapter/section locator, and the validator **rejects** a paywalled citation
marked checked by anyone except `human:<name>`. When you check one against
your own copy, set `checked_on` and `checked_by: human:nathan`. That upgrades
it into a real check and makes primary texts count toward the rule.

The validator warns (does not fail) when a verified item has no primary-text
pointer at all, so gaps are visible.

## Disagreements

When checked sources disagree (a common case is a muscle's exact attachment or
a nerve's contribution being described differently), the item becomes
`disputed`, both citations stay, and the `review_note` states the
disagreement. It is never silently resolved by picking one.

Example found while building: the FMA lists the hypoglossal nerve as a
"branch of" and "regional part of" the pulmonary arterial tree (FMA:45842),
an obvious data error. This is why FMA relations always need a second source.

## Human review

The review queue (`dist/review-queue.json`, built by `python tools/build.py`)
is the to-do list for a person. Each pull request description says how many
items were verified and how many went to the queue. Spot-check suggestions:

1. Pick five verified edges at random per batch and open their locators.
2. Check every `disputed` item.
3. Upgrade primary-text pointers you can confirm from your own books.

## Workflow for a content batch

1. Add nodes with FMA/TA98/Uberon xrefs; run `tools/verify_xrefs.py`.
2. Add edges and attributes, each with citations; read every open source used.
3. Set `verified` only where the rule holds; otherwise `unverified` plus a
   `review_note`.
4. `python tools/validate.py --warnings` must pass; open the pull request with
   counts and a list of anything disputed.

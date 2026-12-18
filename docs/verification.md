# How the dataset is verified

AnatomyGuide's policy, as Nathan set it on 2026-12-16: **full coverage
first, then full accuracy, with every confidence gap acknowledged.** Nothing
is invented. Every shipped fact rests on at least one source that someone
actually checked, and the app always shows how strong that support is.

## Confidence levels

Every node, edge and attribute has a `status`. The build turns it into a
`confidence` the app must display.

| status | confidence | Rule (enforced by `tools/validate.py`) | Shipped? |
|---|---|---|---|
| `verified` | high | At least **two checked citations from independent sources** | yes |
| `provisional` | moderate | Exactly one checked source (or ontologies only for a relational claim) | yes, flagged |
| `disputed` | contested | Checked sources, or expert views, disagree; needs a `confidence_note` | yes, with the note |
| `unverified` | none | No checked source yet: pointers or memory only | **no** |
| `deprecated` | none | Kept only so ids stay stable | no |

- **Checked** means the citation has `checked_on` (a date) and `checked_by`
  (who checked). A citation without them is a *pointer*: it says where a
  reader can look, and it never counts.
- **Independent** means a different `independence_group` in
  `data/sources.yaml`. For example, two StatPearls articles count once.
- **Not out of thin air.** Recall alone never ships. An item with no checked
  source stays `unverified` and out of the build.
- **`confidence_note`** is learner-facing, plain-language text about a known
  gap or debate, such as how the optic nerve is classified. It is required for
  `disputed` items and welcome anywhere else.
- `provisional` and `disputed` items also go to `dist/review-queue.json`,
  so the path from moderate to high confidence stays visible.

## What each source can support

| Source | Access | Used for |
|---|---|---|
| FMA | open, downloaded | Identity (id, name, synonyms, TA98 code). Its relations count as one source, never alone for high confidence, because the FMA has known relation errors. |
| Uberon | open, downloaded | Independent cross-check of FMA ids; part-of paths |
| StatPearls (NCBI Bookshelf) | open, read online | Anatomy facts, clinical correlates, pathologies |
| OpenStax Anatomy & Physiology 2e | open, read online | Foundation-level anatomy and physiology |
| **Expert review** (`expert-nathan`) | a person in the project | Settles well-established facts and classification choices. Counts as one independent source. It must be marked `checked_by: human:<name>`. |
| Gray's Anatomy for Students 5e, First Aid (Nathan owns copies) | paywalled | Pointers until Nathan checks a locator, which turns them into checked sources |
| Moore, Netter | paywalled | Pointers only |

Two further limits apply:
- FMA + Uberon on their own can give high confidence only for identity and
  coarse containment (`part_of`, `member_of_system`, `located_in`). Every other
  edge type, and every attribute, needs a checked text or expert source to be
  `verified`. Without one it is at most `provisional`.
- Claude never marks a paywalled text as checked. The validator rejects it.

### Identity checks are scripted

`tools/verify_xrefs.py` downloads the FMA and Uberon. For every node it
confirms that the FMA id exists, that our name matches FMA's preferred name or
a synonym, that the TA98 code belongs to that FMA class, and that Uberon maps
to the same FMA id. Citations from this check say `checked_by: claude-machine`,
and a separate CI job re-runs it on every pull request.

### Fact checks are read, not recalled

To check a relation, Claude opens the open source, finds the statement, and
records the article and section as the `locator`, with a short note when the
source only describes a structure rather than naming it. Pages are read
through a fetch tool that extracts the relevant passages. That extraction is
itself done by a model, so each locator is precise enough for a quick human
spot-check.

## Errors caught so far

These are the reason a single source is never shown as high confidence:
- The FMA lists the hypoglossal nerve as a "branch of" the pulmonary arterial tree.
- The OpenStax cranial nerve table gives CN XII's target as the larynx and lower
  pharynx, and puts the geniculate ganglion on CN IX.
- The StatPearls cranial nerve overview credits CN IX with the pharyngeal
  constrictors. Only the stylopharyngeus is encoded.
- OpenStax 20.5 says in its text that the internal jugular vein joins the
  brachiocephalic vein, but its venous table says subclavian. We follow the text
  (FMA agrees).
- OpenStax 13.4 gives the cervical plexus roots as C1-C5; StatPearls gives
  C1-C4. Shipped as disputed.
- The FMA files the nerve to thyrohyoid under the ansa cervicalis, and the
  pterygoid plexus as draining to the internal jugular vein. StatPearls differs
  on both, so each edge is provisional with the difference noted.
- The FMA makes the nasociliary nerve a branch of the frontal nerve, and the
  inferior alveolar nerve a branch of the lingual nerve. StatPearls (and
  standard anatomy) has both coming off the parent division (V1; V3 posterior
  trunk). Not encoded from FMA; the edges ship provisional on StatPearls.
- The StatPearls eye article (21498) gives the lateral rectus to the trochlear
  nerve and the superior oblique to the abducens nerve, reversed. It is not
  cited for innervation.
- The StatPearls mandible article (24714) calls the lateral ramus the
  masseter's origin and also puts the masseter on the coronoid process. We
  follow its masseter article (origin zygomatic arch; insertion ramus and
  angle) and record the difference as a confidence note.
- OpenStax Table 11.4 lists the temporomandibular joint as an insertion of the
  medial pterygoid. Not encoded.
- OpenStax 13.4 says the axillary nerve branches from the radial nerve. Both
  are terminal branches of the posterior cord (Radiopaedia, StatPearls). Not
  encoded.
- StatPearls upper limb nerves (22525) says the lower subscapular nerve
  supplies teres minor. FMA gives teres major; teres minor is supplied by the
  axillary nerve in the same article. The teres major edge ships provisional
  on FMA with a confidence note.
- OpenStax Table 11.6 gives gluteus minimus the action "brings the thighs back
  together" (adduction); it abducts the thigh. Not encoded.
- OpenStax 25.3 gives the renal hilum order, anterior to posterior, as artery,
  vein, pelvis; the usual teaching is vein, artery, pelvis. Neither is encoded
  until Nathan checks.
- StatPearls "Cranial Nerve Testing" (143433) says the uvula lifts away from
  the paretic side, and a few lines later that the palate deviates toward the
  affected side. The vagus lesion sign keeps "away" with a confidence note.
- StatPearls "Abducens Nerve Palsy" (17031) lists the Gradenigo triad as
  abducens palsy, facial nerve involvement and trigeminal pain, which does not
  match the usual teaching (petrous apex otitis, retro-orbital pain, VI palsy).
  Gradenigo syndrome is not encoded until a primary text is checked.
- Radiopaedia "Klumpke palsy" says the rare Horner syndrome is contralateral;
  StatPearls 23909 says ipsilateral, which fits the T1 sympathetic pathway.
  Encoded as ipsilateral (provisional) with a confidence note.

## Attachment rule

Origins and insertions point at the most specific landmark the sources name.
A source that names only the bone (e.g. OpenStax "mandible") does not count
toward the status of a landmark-level edge; it is mentioned in the
review_note instead.

## Decisions log

- 2026-12-16 (Nathan): coverage-first policy with confidence levels; expert
  review accepted as a source; Gray's and First Aid owned by Nathan; IX, X and
  XI confirmed through the jugular foramen; the optic nerve classed as CNS,
  with a confidence note.
- 2026-12-18 (Nathan, checking First Aid): unilateral recurrent laryngeal
  nerve compression causes hoarseness. Now verified, with a confidence note
  that StatPearls differs.
- 2026-12-18 (Nathan): cervical plexus roots C1-C5 (C5 via the phrenic nerve;
  sources vary); nasociliary nerve from V1; inferior alveolar nerve from V3;
  cavernous sinus contains the ICA and CN III, IV, VI, V1, V2. Radiopaedia
  added as an open source to back laryngeal muscle actions.
- 2026-12-18 (Nathan, via the project chat): his Gray's is Gray's Anatomy for
  Students, 5th edition (source id `grays-students-5`, was `grays-42`).
  Radiopaedia approved as a source.

## Workflow for a content batch

1. Add nodes with FMA/TA98/Uberon xrefs, then run `tools/verify_xrefs.py`.
2. Add edges and attributes with citations, reading every open source used.
3. Set the status the citations earn: `verified`, `provisional`, or
   `disputed` plus a `confidence_note`. Leave anything with no checked source
   as `unverified`.
4. `python tools/validate.py --warnings` must pass. The pull request lists the
   counts by status.

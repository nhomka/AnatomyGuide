# Dataset schema

The dataset is a **typed graph**, not a tree. A structure can be part of a
larger structure, a member of several systems, located in a region, supplied
by an artery, innervated by a nerve, and affected by pathologies, all at once.

Source files are YAML under `data/`, grouped by topic (for example
`data/head-neck/cranial-nerves.yaml`). The formal schema is
`schema/dataset.schema.json`; sources live in `data/sources.yaml`
(`schema/sources.schema.json`).

`python tools/build.py` compiles everything into `dist/graph.json`, which is
what the app loads. It contains verified, provisional and disputed items, each
with a `confidence` field (`high`, `moderate`, `contested`) that the app must
show; unverified items never ship (see verification.md). `format_version` is 2.

## Nodes

| Field | Meaning |
|---|---|
| `id` | Stable project id, `ag:snake_case_name`. Never renamed once merged. |
| `kind` | `structure`, `system`, `region`, `pathology`, `physiology` |
| `subtype` | Finer class for structures (vocabulary below) |
| `name`, `synonyms`, `abbreviation` | Preferred English name (FMA/TA English where available) and alternates |
| `xrefs` | `fma`, `uberon`, `ta98`, `ta2`, `mesh`, `icd10`, `icd11` |
| `depth` | `foundation`, `boards` (USMLE/COMLEX), `detail` |
| `summary` | 1 to 3 sentences in our own words; every claim must also exist as a cited edge or attribute |
| `status`, `citations` | Verification of the node's identity (see verification.md) |
| `confidence_note` | Learner-facing note on a known confidence gap or debate (also on edges and attributes) |
| `attributes` | Cited key/value facts that are not links to another node |

**Why our own ids instead of FMA ids:** not every node has an FMA id
(pathologies, physiology, some clinical groupings), and if an FMA id turns out
wrong we fix one field instead of re-keying the graph. The 3D mesh map can
still join on `xrefs.fma`.

Structure subtypes: `bone`, `bone_feature`, `foramen`, `canal`, `fissure`,
`joint`, `ligament`, `cartilage`, `muscle`, `tendon`, `fascia`, `nerve`,
`cranial_nerve`, `nerve_branch`, `ganglion`, `plexus`, `nucleus`, `tract`,
`brain_region`, `artery`, `vein`, `venous_sinus`, `lymph_node_group`,
`lymphatic_vessel`, `organ`, `gland`, `mucosa`, `space`, `cavity`,
`membrane`, `tissue`, `cell`, `duct`, `region` (a named zone of an organ,
such as the fundus of the stomach or a colic flexure).

### Attribute keys (initial vocabulary)

| Key | Value | Example |
|---|---|---|
| `cranial_nerve_number` | integer | 12 |
| `fiber_components` | list of functional components | `[GSE]` |
| `modality` | `sensory`, `motor`, `mixed` | `motor` |
| `nucleus` | free text | hypoglossal nucleus, medulla |
| `lesion_sign` | free text | tongue deviates toward the lesioned side on protrusion |
| `clinical_test` | free text | ask the patient to protrude the tongue |
| `classic_presentation` | free text (pathologies) | |
| `clinical_pearl` | free text (pathologies) | pupil involvement suggests compression |
| `action`, `secondary_action` | free text (muscles) | elevates the mandible |
| `function` | free text (nerves, organs, cells) | sensation from the larynx above the vocal folds |
| `course` | free text | right RLN hooks under the subclavian artery |
| `bifurcation_level` | free text (arteries) | about C4 |
| `spinal_roots` | free text (plexuses, spinal nerves) | C2-C3 |
| `drainage_territory` | free text (lymph node groups) | posterior scalp |
| `vertebral_level` | free text | C6 |
| `paired` | `paired` or `unpaired` | unpaired |
| `number`, `location`, `embryology` | free text | superior glands from the 4th pharyngeal pouch |
| `layer` | free text (eyeball parts) | vascular tunic (uvea) |
| `wall_roof`, `wall_floor`, `wall_medial`, `wall_lateral`, `wall_posterior` | free text (cavities) | frontal bone |
| `supply_territory` | free text (arteries) | midgut: second part of duodenum to splenic flexure |
| `peritoneal_relation` | free text | retroperitoneal |
| `innervation_note` | free text, when no nerve node fits | somatic intercostal and lumbar nerves |
| `note_for_learners` | free text: a high-yield contrast or exception | tensor veli palatini is the one palate muscle not supplied by the vagus |

## Edges

Edges always read **from → to**, as a sentence: *from* `type` *to*.
Inverses (e.g. "has part", "innervates") are derived by the app, never stored.
Innervation is recorded against the most specific nerve the sources support
(e.g. cricothyroid to the external laryngeal nerve), so "what does the vagus
supply" must follow `branch_of` edges transitively.

| Type | From → To | Reads as |
|---|---|---|
| `part_of` | part → whole | the tongue is part of the oral cavity |
| `member_of_system` | structure → system | the hypoglossal nerve is a member of the nervous system |
| `located_in` | structure → region | the hypoglossal nerve is located in the head and neck |
| `branch_of` | branch → parent (nerve or artery) | the lingual nerve is a branch of the mandibular nerve |
| `tributary_of` | smaller vein → larger vein | |
| `continuous_with` | structure → structure | |
| `innervated_by` | structure → nerve | genioglossus is innervated by the hypoglossal nerve |
| `arterial_supply` | structure → artery | the tongue's arterial supply is the lingual artery |
| `venous_drainage` | structure → vein | |
| `lymphatic_drainage` | structure → node group | |
| `passes_through` | structure → foramen/canal | the hypoglossal nerve passes through the hypoglossal canal |
| `origin`, `insertion` | muscle → bone or feature | |
| `articulates_with` | bone → bone (stored once) | |
| `has_function` | structure or system → physiology | |
| `affects` | pathology → structure/system/region/physiology | |
| `related_physiology` | any → any | |

`qualifiers` add typed context, for example
`{component: motor}` on `innervated_by` for a mixed nerve, or
`{fiber: GVE}` for a parasympathetic pathway.

## Validation (tools/validate.py, runs in CI)

- Every file matches the JSON schema; every source id exists.
- Node ids are unique; every edge points at existing nodes; an FMA id is used once.
- Edge endpoints have allowed kinds (e.g. `member_of_system` must end at a system).
- No cycles in `part_of`, `branch_of`, `tributary_of`.
- Status rules: verified needs two independent checked sources, provisional
  needs one, disputed needs a `confidence_note`; paywalled and expert-review
  sources can only be marked checked by a human.
- A shipped edge or attribute cannot hang off a node that does not ship.

`tools/verify_xrefs.py` (separate CI job) checks FMA, TA98 and Uberon ids
against the downloaded ontologies.

// Study topics: named sets of structures, each with the view that suits it. Picking a topic
// sets up the model and limits both quiz modes to it. A topic is defined by rules, so new
// dataset structures join it automatically when they fall in one of its viewer groups or
// branch trees. Topics are app configuration for navigation, not dataset facts.
import { isWithin, type Dataset, type Layer } from './data';
import { branchesOf } from './identify';

export interface Topic {
  id: string;
  name: string;
  short?: string; // name inside its area ("Bones" under Upper limb)
  view: string; // a preset id from presets.ts
  groups?: string[]; // "layer/group" from scripts/mesh-groups.json: structures with a mesh there
  trees?: string[]; // a node, its branches at any depth and its parts
  nodes?: string[]; // single structures
  exclude?: string[];
}

/**
 * The rest of the body, region by region, one topic per layer. Body meshes are grouped into
 * regions by where their bounding box sits (scripts/extract-head-neck.mjs, regionOf), so a long
 * structure such as the aorta falls in one region only. A first cut until the dataset carries
 * region tags.
 */
export const BODY_REGIONS = [
  { id: 'thorax', name: 'Thorax and upper back', groups: ['Thorax and upper back'] },
  { id: 'abdomen', name: 'Abdomen and lower back', groups: ['Abdomen and lower back'] },
  // The external genitalia sit below the pelvis's cut-off height, so they land in "Lower limb".
  { id: 'pelvis', name: 'Pelvis', groups: ['Pelvis', 'Female pelvis'], organs: ['Pelvis', 'Female pelvis', 'Lower limb'] },
  { id: 'upper-limb', name: 'Upper limb', groups: ['Upper limb'] },
  { id: 'lower-limb', name: 'Lower limb', groups: ['Lower limb'], organs: [] },
] as { id: string; name: string; groups: string[]; organs?: string[] }[];
export const BODY_LAYERS: { layer: Layer; name: string }[] = [
  { layer: 'bones', name: 'Bones' }, { layer: 'muscles', name: 'Muscles' }, { layer: 'nerves', name: 'Nerves' },
  { layer: 'vessels', name: 'Vessels' }, { layer: 'lymphatics', name: 'Lymphatics' }, { layer: 'organs', name: 'Organs' },
  { layer: 'ligaments', name: 'Joints, ligaments and fasciae' },
];
export const regionGroups = (r: (typeof BODY_REGIONS)[number], layer: Layer) => (layer === 'organs' && r.organs) || r.groups;
export const bodyTopicId = (region: string, layer: string) => `body-${region}-${layer}`;

const CN = (n: string) => `ag:${n}_nerve`;

export const TOPICS: Topic[] = [
  { id: 'cranial-nerves', name: 'Cranial nerves', view: 'cranial-base',
    groups: ['nerves/Cranial nerves'], exclude: ['ag:chorda_tympani'] },
  { id: 'skull', name: 'Skull and mandible', view: 'skull',
    nodes: ['ag:skull', 'ag:frontal_bone', 'ag:parietal_bone', 'ag:occipital_bone', 'ag:temporal_bone', 'ag:sphenoid_bone', 'ag:ethmoid_bone',
      'ag:maxilla', 'ag:zygomatic_bone', 'ag:nasal_bone', 'ag:lacrimal_bone', 'ag:palatine_bone', 'ag:vomer', 'ag:inferior_nasal_concha', 'ag:mandible', 'ag:hyoid_bone'] },
  { id: 'orbit', name: 'Orbit and eye', view: 'orbit',
    groups: ['muscles/Extraocular', 'senses/Eye', 'senses/Lacrimal apparatus'],
    nodes: [CN('optic'), CN('oculomotor'), CN('trochlear'), CN('abducens'), CN('ophthalmic'), 'ag:ophthalmic_artery', 'ag:central_retinal_artery', 'ag:superior_ophthalmic_vein'] },
  { id: 'trigeminal', name: 'Trigeminal nerve and its branches', view: 'mastication', trees: [CN('trigeminal')] },
  { id: 'mastication', name: 'Mastication and the TMJ', view: 'mastication',
    groups: ['muscles/Mastication'], nodes: ['ag:temporomandibular_joint', 'ag:mandible', CN('mandibular'), 'ag:maxillary_artery'] },
  { id: 'facial', name: 'Facial nerve and facial expression', view: 'facial-nerve',
    groups: ['muscles/Facial expression and scalp'], trees: [CN('facial')], nodes: ['ag:parotid_gland', 'ag:parotid_duct'] },
  { id: 'tongue', name: 'Tongue and floor of mouth', view: 'tongue',
    groups: ['muscles/Tongue and floor of mouth'], nodes: ['ag:tongue', CN('hypoglossal'), CN('lingual'), 'ag:chorda_tympani', 'ag:submandibular_gland', 'ag:sublingual_gland', 'ag:submandibular_duct'] },
  { id: 'pharynx', name: 'Pharynx and palate', view: 'pharynx',
    groups: ['muscles/Pharynx and palate', 'organs/Mouth'],
    nodes: ['ag:pharynx', 'ag:nasopharynx', 'ag:oropharynx', 'ag:laryngopharynx', 'ag:esophagus', 'ag:palatine_tonsil', CN('glossopharyngeal'), CN('vagus')], exclude: ['ag:tongue'] },
  { id: 'larynx', name: 'Larynx and thyroid', view: 'larynx',
    groups: ['muscles/Larynx'],
    nodes: ['ag:larynx', 'ag:thyroid_cartilage', 'ag:cricoid_cartilage', 'ag:arytenoid_cartilage', 'ag:corniculate_cartilage', 'ag:epiglottis', 'ag:trachea',
      'ag:cricothyroid_ligament', 'ag:thyroid_gland', 'ag:parathyroid_gland', 'ag:inferior_thyroid_artery', 'ag:thyrocervical_trunk', 'ag:superior_thyroid_vein', CN('vagus')] },
  { id: 'neck', name: 'Neck muscles and fascia', view: 'neck',
    groups: ['muscles/Superficial neck (SCM, trapezius)', 'muscles/Infrahyoid', 'muscles/Fasciae'], nodes: [CN('accessory'), 'ag:sympathetic_trunk', 'ag:hyoid_bone'] },
  { id: 'arteries', name: 'Arteries of the head and neck', view: 'arteries', groups: ['vessels/Arteries'] },
  { id: 'veins', name: 'Veins and dural sinuses', view: 'veins', groups: ['vessels/Veins'] },
  { id: 'lymph', name: 'Lymph nodes of the head and neck', view: 'lymph', groups: ['lymphatics/All'] },
  { id: 'nose-ear', name: 'Nose, sinuses and ear', view: 'nose-ear',
    groups: ['bones/Ear ossicles', 'senses/Ear'],
    nodes: ['ag:nasal_cavity', 'ag:nasal_septum', 'ag:septal_nasal_cartilage', 'ag:inferior_nasal_concha', 'ag:ethmoidal_sinus', 'ag:nasopharynx', CN('olfactory'), CN('vestibulocochlear')] },
  { id: 'glands', name: 'Glands of the head and neck', view: 'glands', groups: ['organs/Glands'] },
  ...BODY_TOPICS(),
];

function BODY_TOPICS(): Topic[] {
  return BODY_REGIONS.flatMap((r) => BODY_LAYERS.map((l) => ({
    id: bodyTopicId(r.id, l.layer), name: `${r.name}: ${l.name.toLowerCase()}`, short: l.name,
    view: bodyTopicId(r.id, l.layer), groups: regionGroups(r, l.layer).map((g) => `${l.layer}/${g}`),
  })));
}

/**
 * Areas group topics for choosing what to study: a tree of areas whose leaves are topic ids.
 * Navigation only, like the topics themselves.
 */
export interface Area { id: string; name: string; children: (Area | string)[] }
export const AREAS: Area[] = [
  { id: 'head-neck', name: 'Head and neck', children: [
    { id: 'hn-bones', name: 'Skull', children: ['skull'] },
    { id: 'hn-nerves', name: 'Cranial nerves', children: ['cranial-nerves', 'trigeminal', 'facial'] },
    { id: 'hn-senses', name: 'Eye, ear and nose', children: ['orbit', 'nose-ear'] },
    { id: 'hn-mouth', name: 'Mouth, pharynx and larynx', children: ['mastication', 'tongue', 'pharynx', 'larynx'] },
    { id: 'hn-neck', name: 'Neck and glands', children: ['neck', 'glands'] },
    { id: 'hn-vessels', name: 'Vessels and lymph', children: ['arteries', 'veins', 'lymph'] },
  ] },
  ...BODY_REGIONS.map((r) => ({ id: r.id, name: r.name, children: BODY_LAYERS.map((l) => bodyTopicId(r.id, l.layer)) })),
];

/** The topic ids under an area (or the topic itself). */
export function topicsUnder(a: Area | string): string[] {
  return typeof a === 'string' ? [a] : a.children.flatMap(topicsUnder);
}

/** Areas and topics with no structures on the model in this dataset are left out. */
export function liveAreas(ds: Dataset, areas: (Area | string)[] = AREAS): (Area | string)[] {
  const out: (Area | string)[] = [];
  for (const a of areas) {
    if (typeof a === 'string') { const t = topicById(a); if (t && topicNodes(ds, t).length) out.push(a); continue; }
    const children = liveAreas(ds, a.children);
    if (children.length) out.push({ ...a, children });
  }
  return out;
}

export const topicById = (id: string) => TOPICS.find((t) => t.id === id);

/** Every structure in the chosen topics; null when nothing is chosen (everything). */
export function areaNodes(ds: Dataset, topicIds: string[]): Set<string> | null {
  if (!topicIds.length) return null;
  const out = new Set<string>();
  for (const id of topicIds) { const t = topicById(id); if (t) for (const n of topicNodes(ds, t)) out.add(n); }
  return out;
}

/** "Orbit and eye, Larynx and thyroid and 3 more", naming whole areas where every topic in them is chosen. */
export function areasLabel(ds: Dataset, topicIds: string[], max = 3): string {
  if (!topicIds.length) return 'Everything';
  const chosen = new Set(topicIds);
  const names: string[] = [];
  const walk = (a: Area | string) => {
    if (typeof a === 'string') { if (chosen.has(a)) names.push(topicById(a)!.name); return; }
    const all = topicsUnder(a);
    if (all.every((t) => chosen.has(t))) names.push(a.name); else a.children.forEach(walk);
  };
  liveAreas(ds).forEach(walk);
  return names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
}

/** The topic's structures that are on the model (so they can be asked), sorted by name. */
const cache = new WeakMap<Dataset, Map<string, string[]>>();
export function topicNodes(ds: Dataset, t: Topic): string[] {
  const c = cache.get(ds) ?? new Map<string, string[]>();
  cache.set(ds, c);
  if (!c.has(t.id)) c.set(t.id, computeTopic(ds, t));
  return c.get(t.id)!;
}

function computeTopic(ds: Dataset, t: Topic): string[] {
  const ids = new Set<string>();
  for (const [node, meshes] of ds.meshesByNode) {
    if (t.groups?.some((g) => meshes.some((m) => { const i = ds.meshes.get(m); return i && `${i.layer}/${i.group}` === g; }))) ids.add(node);
  }
  for (const n of t.nodes ?? []) ids.add(n);
  for (const root of t.trees ?? []) {
    ids.add(root);
    for (const b of branchesOf(ds, root)) ids.add(b.node.id);
    for (const node of ds.meshesByNode.keys()) if (isWithin(ds, node, root) === 'part') ids.add(node);
  }
  for (const x of t.exclude ?? []) ids.delete(x);
  return [...ids].filter((id) => ds.meshesByNode.has(id) && ds.nodes.has(id))
    .sort((a, b) => ds.nodes.get(a)!.name.localeCompare(ds.nodes.get(b)!.name));
}

/** Every mesh of the topic's structures: what the camera frames. */
export function topicMeshes(ds: Dataset, nodes: string[]): string[] {
  return nodes.flatMap((n) => ds.meshesByNode.get(n) ?? []);
}

/** What the quiz modes ask from: a topic, a drill list (weak or missed structures) or everything. */
export type StudySet = { kind: 'topic'; id: string } | { kind: 'drill'; name: string; ids: string[] } | null;

export function studySetNodes(ds: Dataset, s: StudySet): Set<string> | null {
  if (!s) return null;
  if (s.kind === 'drill') return new Set(s.ids);
  const t = TOPICS.find((x) => x.id === s.id);
  return t ? new Set(topicNodes(ds, t)) : null;
}

export function studySetName(s: StudySet): string {
  if (!s) return 'All structures';
  if (s.kind === 'drill') return s.name;
  return TOPICS.find((x) => x.id === s.id)?.name ?? 'All structures';
}

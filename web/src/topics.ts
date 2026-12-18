// Study topics: named sets of structures, each with the view that suits it. Picking a topic
// sets up the model and limits both quiz modes to it. A topic is defined by rules, so new
// dataset structures join it automatically when they fall in one of its viewer groups or
// branch trees. Topics are app configuration for navigation, not dataset facts.
import { isWithin, type Dataset } from './data';
import { branchesOf } from './identify';

export interface Topic {
  id: string;
  name: string;
  view: string; // a preset id from presets.ts
  groups?: string[]; // "layer/group" from scripts/mesh-groups.json: structures with a mesh there
  trees?: string[]; // a node, its branches at any depth and its parts
  nodes?: string[]; // single structures
  exclude?: string[];
}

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
];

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

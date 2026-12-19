// Preset study views: which layers and groups are shown, an optional cut-away height,
// and where the camera looks from. These only set up the viewer; they are not data.
import type { Dataset, Layer } from './data';
import { DEFAULT_LAYERS, useStore, type LayerMode } from './store';
import { BODY_LAYERS, BODY_REGIONS, TOPICS, bodyTopicId, regionGroups, topicMeshes, topicNodes } from './topics';

export interface Preset {
  id: string;
  name: string;
  note: string;
  layers: Partial<Record<Layer, LayerMode>>; // unlisted layers are hidden, except landmark pins, which stay shown
  groups?: Partial<Record<Layer, string[]>>; // only these groups of a layer are shown
  clipY?: number; // cut away everything above this height (metres, model space)
  dir: [number, number, number]; // camera direction from the focus (+x model's left, +y up, +z front)
  focus?: RegExp; // meshes the camera frames; a topic's view frames the topic's own structures when this is left out
  zoom?: number; // distance multiplier, default 1
  isolate?: RegExp; // these meshes stay solid; everything else shown is see-through
  only?: Layer[]; // in these layers, show only the structures of the topic that uses this view
  wholeBody?: boolean; // needs the rest of the body loaded
  topicOnly?: boolean; // a topic's own view, left out of the view menu
}

const CN = ['Cranial nerves', 'Trigeminal divisions and branches'];

export const PRESETS: Preset[] = [
  {
    id: 'cranial-base', name: 'Cranial base, interior',
    note: 'Skull cap cut away, brain removed. Cranial nerves at their foramina; pituitary in the sella. Use the cut-away slider to raise or lower the cut.',
    layers: { bones: 'solid', nerves: 'solid', senses: 'solid', organs: 'solid' },
    groups: { nerves: CN, organs: ['Glands'], bones: ['Skull', 'Ear ossicles'] },
    clipY: 1.625, dir: [0, 1, 0.12], focus: /^(Sphenoid bone|Occipital bone|Temporal bone\.[lr])$/, zoom: 0.9,
  },
  {
    id: 'orbit', name: 'Orbit, from the side',
    note: 'Extraocular muscles and the nerves of the orbit (II, III, IV, VI and V1), with the bony walls see-through.',
    layers: { bones: 'ghost', muscles: 'solid', nerves: 'solid', senses: 'solid' },
    groups: { muscles: ['Extraocular'], nerves: CN, senses: ['Eye', 'Lacrimal apparatus'] },
    only: ['nerves'],
    dir: [1, 0.15, 0.55], focus: /^(Lateral rectus muscle|Medial rectus muscle|Superior rectus muscle|Inferior rectus muscle)\.l$/, zoom: 1.6,
  },
  {
    id: 'mastication', name: 'Muscles of mastication and V3',
    note: 'Masseter, temporalis and the pterygoids with the mandibular nerve and its branches.',
    layers: { bones: 'ghost', muscles: 'solid', nerves: 'solid' },
    groups: { muscles: ['Mastication'], nerves: CN },
    dir: [1, 0.05, 0.35], focus: /^(Superficial part of masseter|Temporalis muscle|Medial pterygoid muscle)\.l$/,
  },
  {
    id: 'facial-nerve', name: 'Facial nerve and parotid',
    note: 'The facial nerve and its pieces stay solid; the parotid gland, facial muscles and bones are see-through. Click a piece to see or name its branch.',
    layers: { bones: 'ghost', muscles: 'solid', nerves: 'solid', organs: 'solid' },
    groups: { muscles: ['Facial expression and scalp', 'Mastication'], nerves: ['Cranial nerves'], organs: ['Glands'] },
    isolate: /^(Facial nerve \(VII\)|Chorda tympani)\.[lr](#\d+)?$/,
    dir: [1, 0.1, 0.7], focus: /^Facial nerve \(VII\)\.l(#\d+)?$/, zoom: 1.2,
  },
  {
    id: 'tongue', name: 'Tongue and hypoglossal nerve',
    note: 'Extrinsic tongue and floor-of-mouth muscles with CN XII, IX and V3 branches.',
    layers: { bones: 'ghost', muscles: 'solid', nerves: 'solid', organs: 'ghost' },
    groups: { muscles: ['Tongue and floor of mouth', 'Pharynx and palate'], nerves: CN, organs: ['Mouth'] },
    dir: [1, -0.15, 0.3], focus: /^(Hypoglossal nerve \(XII\)\.l(#\d+)?|Genioglossus muscle\.l|Hyoglossus muscle\.l)$/, zoom: 1.1,
  },
  {
    id: 'brainstem', name: 'Brainstem and cranial nerve origins',
    note: 'Brainstem from the front and below, with the cranial nerves leaving it.',
    layers: { brain: 'solid', nerves: 'solid' },
    groups: { brain: ['Brainstem and cranial nerve nuclei', 'Forebrain (deep structures)'], nerves: ['Cranial nerves'] },
    dir: [0, -0.35, 1], focus: /^(Pons|Medulla oblongata|Midbrain)\.[lr]$/, zoom: 1.6,
  },
  {
    id: 'neck', name: 'Neck, from the side',
    note: 'Superficial and deep neck muscles with CN XI and the brachial plexus roots.',
    layers: { bones: 'ghost', muscles: 'solid', nerves: 'solid', organs: 'solid' },
    groups: { muscles: ['Superficial neck (SCM, trapezius)', 'Infrahyoid', 'Deep neck and back'], nerves: ['Cranial nerves', 'Brachial plexus and other'], organs: ['Glands', 'Pharynx, larynx and airway'] },
    dir: [1, 0.05, 0.25], focus: /^Sternocleidomastoid muscle\.l$/, zoom: 1.2,
  },
  {
    id: 'skull', name: 'Skull, from the front and side',
    note: 'The bones of the skull and the mandible, with nothing in front of them.',
    layers: { bones: 'solid' },
    groups: { bones: ['Skull', 'Mandible', 'Hyoid'] },
    dir: [0.8, 0.15, 1], focus: /^(Frontal bone|Mandible)$/, zoom: 1.1,
  },
  {
    id: 'pharynx', name: 'Pharynx and palate, from behind',
    note: 'Pharyngeal constrictors, the soft palate and the pharynx from behind, with CN IX and X.',
    layers: { bones: 'ghost', muscles: 'solid', nerves: 'solid', organs: 'solid', lymphatics: 'ghost' },
    groups: { muscles: ['Pharynx and palate'], nerves: ['Cranial nerves'], organs: ['Pharynx, larynx and airway', 'Mouth'] },
    dir: [0.35, 0.1, -1], focus: /^(Superior pharyngeal constrictor|Middle pharyngeal constrictor)\.[lr]$/, zoom: 1.3,
  },
  {
    id: 'larynx', name: 'Larynx and thyroid, from the front',
    note: 'Laryngeal cartilages and muscles, the thyroid and parathyroids, and the vessels and nerves that reach them.',
    layers: { bones: 'solid', muscles: 'solid', nerves: 'solid', organs: 'solid', vessels: 'ghost', ligaments: 'solid' },
    groups: { bones: ['Cartilages (larynx and nose)', 'Hyoid'], muscles: ['Larynx'], nerves: ['Cranial nerves'], organs: ['Glands', 'Pharynx, larynx and airway'], vessels: ['Arteries', 'Veins'] },
    dir: [0.45, 0.05, 1], focus: /^(Thyroid cartilage|Cricoid cartilage|Thyroid gland)$/, zoom: 3,
  },
  {
    id: 'arteries', name: 'Arteries of the head and neck',
    note: 'The carotid system, vertebral arteries and their branches, with the bones see-through.',
    layers: { bones: 'ghost', vessels: 'solid' },
    groups: { vessels: ['Arteries'] },
    dir: [1, 0.1, 0.45], focus: /^(External carotid artery|Internal carotid artery)\.l$/, zoom: 1.1,
  },
  {
    id: 'veins', name: 'Veins and dural venous sinuses',
    note: 'Dural sinuses, the jugular veins and facial veins, with the bones see-through.',
    layers: { bones: 'ghost', vessels: 'solid' },
    groups: { vessels: ['Veins'] },
    dir: [1, 0.25, 0.35], focus: /^(Internal jugular vein\.l|Superior sagittal sinus|Transverse sinus\.l)$/, zoom: 1,
  },
  {
    id: 'lymph', name: 'Lymph nodes of the head and neck',
    note: 'Lymph node groups with the main glands and muscles for orientation.',
    layers: { bones: 'ghost', muscles: 'ghost', organs: 'ghost', lymphatics: 'solid' },
    groups: { muscles: ['Superficial neck (SCM, trapezius)'], organs: ['Glands'] },
    dir: [1, 0.05, 0.6], focus: /^Jugulodigastric node\.l$/, zoom: 4,
  },
  {
    id: 'nose-ear', name: 'Nose, sinuses and ear',
    note: 'Nasal cavity, septum and conchae, the middle ear and ossicles, and the auditory tube, with the skull see-through.',
    layers: { bones: 'solid', organs: 'solid', senses: 'solid', nerves: 'solid' },
    groups: { bones: ['Ear ossicles', 'Cartilages (larynx and nose)'], organs: ['Pharynx, larynx and airway'], senses: ['Ear'], nerves: ['Cranial nerves'] },
    dir: [1, 0.15, 0.6], zoom: 1,
  },
  {
    id: 'glands', name: 'Glands of the head and neck',
    note: 'Salivary glands and their ducts, the thyroid, parathyroids and pituitary.',
    layers: { bones: 'ghost', organs: 'solid' },
    groups: { organs: ['Glands'] },
    dir: [1, 0.1, 0.7], focus: /^(Parotid gland\.l|Submandibular gland\.l|Thyroid gland)$/, zoom: 1,
  },
  ...BODY_PRESETS(),
];

/** One view per whole-body topic: its region's bones see-through around the layer studied. */
function BODY_PRESETS(): Preset[] {
  return BODY_REGIONS.flatMap((r) => BODY_LAYERS.map((l): Preset => ({
    id: bodyTopicId(r.id, l.layer), name: `${r.name}: ${l.name.toLowerCase()}`, topicOnly: true, wholeBody: true,
    note: `${l.name} of the ${r.name.toLowerCase()}${l.layer === 'bones' ? '' : ', with its bones see-through'}.`,
    layers: { bones: l.layer === 'bones' ? 'solid' : 'ghost', [l.layer]: 'solid' },
    groups: { bones: [...r.groups], [l.layer]: [...regionGroups(r, l.layer)] },
    dir: r.id === 'upper-limb' || r.id === 'lower-limb' ? [0.6, 0.1, 1] : [0.35, 0.1, 1], zoom: 0.95,
  })));
}

/** Sets up a view. `frame` is what the camera looks at when the preset names no focus of its own. */
export function applyPreset(ds: Dataset, p: Preset, frame: string[] = []) {
  // Layers limited to the topic's own structures (the orbit's nerves, not every cranial nerve).
  const topic = TOPICS.find((t) => t.view === p.id);
  const scope = p.only && topic ? new Set(topicNodes(ds, topic)) : null;
  const hiddenMeshes = scope ? [...ds.meshes.values()].filter((m) => p.only!.includes(m.layer) && !scope.has(ds.meshLinks.get(m.id)?.node ?? '')).map((m) => m.id) : [];
  const layers = Object.fromEntries(Object.keys(DEFAULT_LAYERS).map((l) => [l, p.layers[l as Layer] ?? (l === 'landmarks' ? 'solid' : 'hidden')])) as Record<Layer, LayerMode>;
  const hiddenGroups: string[] = [];
  for (const [layer, keep] of Object.entries(p.groups ?? {}) as [Layer, string[]][]) {
    for (const g of ds.groups.get(layer) ?? []) if (!keep.includes(g)) hiddenGroups.push(`${layer}/${g}`);
  }
  useStore.getState().set({
    layers, hiddenGroups, hiddenMeshes, slice: p.clipY != null ? { axis: 'axial', pos: p.clipY, remove: 1 } : null,
    selectedNode: null, selectedMesh: null, preset: p.id, quizDelta: null, ...(p.wholeBody ? { wholeBody: true } : {}),
    isolated: p.isolate ? [...ds.meshes.keys()].filter((id) => p.isolate!.test(id)) : null,
  });
  const ids = p.focus ? [...ds.meshes.keys()].filter((id) => p.focus!.test(id)) : frame;
  // The box the meshes will fill, for when they haven't loaded yet (the rest of the body loads on demand).
  const box = boundsOf(ds, ids);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('ag-view', { detail: { ids, dir: p.dir, zoom: p.zoom ?? 1, box } }));
}

function boundsOf(ds: Dataset, ids: string[]): { min: number[]; max: number[] } | null {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const id of ids) {
    const m = ds.meshes.get(id);
    if (!m) continue;
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], m.min[i]); max[i] = Math.max(max[i], m.max[i]); }
  }
  return min[0] <= max[0] ? { min, max } : null;
}

/**
 * Back to the view in use: the study topic's view (framed on the topic) or the chosen preset,
 * undoing hides, groups and layer changes made since. Returns false when no view is in use.
 */
export function restoreView(ds: Dataset): boolean {
  const st = useStore.getState();
  const topic = st.studySet?.kind === 'topic' ? TOPICS.find((t) => t.id === (st.studySet as { id: string }).id) : null;
  const p = PRESETS.find((x) => x.id === (topic?.view ?? st.preset));
  if (!p) return false;
  applyPreset(ds, p, topic ? topicMeshes(ds, topicNodes(ds, topic)).filter((m) => !m.endsWith('.r')) : []);
  return true;
}

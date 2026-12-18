// Preset study views: which layers and groups are shown, an optional cut-away height,
// and where the camera looks from. These only set up the viewer; they are not data.
import type { Dataset, Layer } from './data';
import { DEFAULT_LAYERS, useStore, type LayerMode } from './store';

export interface Preset {
  id: string;
  name: string;
  note: string;
  layers: Partial<Record<Layer, LayerMode>>; // unlisted layers are hidden, except landmark pins, which stay shown
  groups?: Partial<Record<Layer, string[]>>; // only these groups of a layer are shown
  clipY?: number; // cut away everything above this height (metres, model space)
  dir: [number, number, number]; // camera direction from the focus (+x model's left, +y up, +z front)
  focus: RegExp; // meshes the camera frames
  zoom?: number; // distance multiplier, default 1
  isolate?: RegExp; // these meshes stay solid; everything else shown is see-through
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
    note: 'Extraocular muscles and the nerves of the orbit, with the bony walls see-through.',
    layers: { bones: 'ghost', muscles: 'solid', nerves: 'solid', senses: 'solid' },
    groups: { muscles: ['Extraocular'], nerves: CN, senses: ['Eye', 'Lacrimal apparatus'] },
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
];

export function applyPreset(ds: Dataset, p: Preset) {
  const layers = Object.fromEntries(Object.keys(DEFAULT_LAYERS).map((l) => [l, p.layers[l as Layer] ?? (l === 'landmarks' ? 'solid' : 'hidden')])) as Record<Layer, LayerMode>;
  const hiddenGroups: string[] = [];
  for (const [layer, keep] of Object.entries(p.groups ?? {}) as [Layer, string[]][]) {
    for (const g of ds.groups.get(layer) ?? []) if (!keep.includes(g)) hiddenGroups.push(`${layer}/${g}`);
  }
  useStore.getState().set({
    layers, hiddenGroups, hiddenMeshes: [], clipY: p.clipY ?? null,
    selectedNode: null, selectedMesh: null, preset: p.id,
    isolated: p.isolate ? [...ds.meshes.keys()].filter((id) => p.isolate!.test(id)) : null,
  });
  const ids = [...ds.meshes.keys()].filter((id) => p.focus.test(id));
  window.dispatchEvent(new CustomEvent('ag-view', { detail: { ids, dir: p.dir, zoom: p.zoom ?? 1 } }));
}

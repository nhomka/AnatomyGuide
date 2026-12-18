// Landmark pins: points on a bone that stand for a feature with no mesh of its own
// (foramina, canals, fissures). A pin is a dataset structure's position, placed by a
// person clicking the model, never computed or guessed. Pins become small marker meshes
// so that search, Find the structure and Identify treat them like any other structure.
import type { Dataset, MeshInfo, MeshLink } from './data';

export type Vec3 = [number, number, number];
export interface Pin { point: Vec3; normal?: Vec3; on?: string; status: 'candidate' | 'verified'; by: string; note?: string }
/** Pins by node id, then by side key: 'l' (model's left, +X), 'r' or 'm' (midline). */
export type Pins = Record<string, Record<string, Pin>>;
export interface PinFile { _about?: string; pins: Pins }

export const PIN_RADIUS = 0.0022; // metres
// Bone features that can carry a pin.
export const PINNABLE = new Set(['foramen', 'canal', 'fissure', 'meatus', 'bone_feature', 'notch', 'process', 'fossa']);

export const sideOf = (x: number) => (x > 0.004 ? 'l' : x < -0.004 ? 'r' : 'm');
export const pinId = (node: string, side: string) => `pin:${node}${side === 'm' ? '' : `.${side}`}`;
export const isPin = (id: string) => id.startsWith('pin:');

/** Merges pins (the repo's, then this browser's) into a copy of the dataset as marker meshes. */
export function withPins(ds: Dataset, ...sources: Pins[]): Dataset {
  const merged: Pins = {};
  for (const src of sources) for (const [node, sides] of Object.entries(src)) merged[node] = { ...merged[node], ...sides };
  const meshLinks = new Map(ds.meshLinks);
  const meshesByNode = new Map(ds.meshesByNode);
  const meshes = new Map(ds.meshes);
  for (const [node, sides] of Object.entries(merged)) {
    if (!ds.nodes.has(node)) continue;
    for (const [side, pin] of Object.entries(sides)) {
      const id = pinId(node, side);
      const [x, y, z] = pin.point;
      const r = PIN_RADIUS;
      const info: MeshInfo = { id, file: 'bones', layer: 'landmarks', group: 'Landmark pins', min: [x - r, y - r, z - r], max: [x + r, y + r, z + r] };
      const link: MeshLink = {
        node, fma: ds.nodes.get(node)!.xrefs?.fma ?? null, side: side === 'l' ? 'left' : side === 'r' ? 'right' : 'midline',
        file: 'bones', mapping_method: 'pin', mapping_status: pin.status, note: pin.note,
      };
      meshes.set(id, info);
      meshLinks.set(id, link);
      meshesByNode.set(node, [...(meshesByNode.get(node) ?? []).filter((m) => m !== id), id]);
    }
  }
  const groups = new Map(ds.groups);
  if (Object.keys(merged).length) groups.set('landmarks', ['Landmark pins']);
  return { ...ds, meshLinks, meshesByNode, meshes, groups, pins: merged, unmapped: ds.unmapped.filter((u) => !meshesByNode.has(u.node)) };
}

import { setAltNames } from './answers';

// Loads the dataset (graph.json, format_version 2) and the app-owned mesh map,
// and builds the indexes the viewer, info panel and quiz use.

export type Confidence = 'high' | 'moderate' | 'contested';

export interface Citation {
  source: string;
  locator?: string;
  checked_on?: string;
  checked_by?: string;
  note?: string;
}

export interface Attribute {
  key: string;
  value: unknown;
  status: string;
  confidence: Confidence;
  confidence_note?: string;
  note?: string;
  citations?: Citation[];
}

export interface GraphNode {
  id: string;
  kind: string;
  subtype?: string;
  name: string;
  synonyms?: string[];
  xrefs?: Record<string, string>;
  depth?: string;
  status: string;
  confidence: Confidence;
  confidence_note?: string;
  citations?: Citation[];
  attributes?: Attribute[];
}

export interface GraphEdge {
  type: string;
  from: string;
  to: string;
  status: string;
  confidence: Confidence;
  confidence_note?: string;
  qualifiers?: Record<string, unknown>;
  citations?: Citation[];
}

export interface Source {
  id: string;
  title: string;
  edition?: string;
  year?: number;
  url?: string;
}

export interface MeshLink {
  node: string;
  fma: string | null;
  side: 'left' | 'right' | 'midline';
  file: ModelFile;
  mapping_method: 'name-exact' | 'name-plus-muscle' | 'name-parts' | 'source-name' | 'pin';
  mapping_status: 'candidate' | 'verified' | 'rejected';
  note?: string;
}

export interface MeshInfo {
  id: string;
  parent?: string; // set on a piece split from a fused source mesh
  file: ModelFile; // the GLB it is stored in
  layer: Layer; // viewer layer and group, from scripts/mesh-groups.json (navigation only)
  group: string;
  sex?: Sex; // only in this body: female pelvis meshes, and the male organs and pelvic bones they replace
  min: [number, number, number];
  max: [number, number, number];
}

export const LAYERS = ['landmarks', 'bones', 'muscles', 'nerves', 'brain', 'senses', 'vessels', 'organs', 'ligaments', 'lymphatics'] as const;
export type Layer = (typeof LAYERS)[number];
export const BASE_FILES = ['bones', 'muscles', 'nerves', 'vessels', 'organs', 'ligaments', 'lymphatics'] as const;
export type BaseFile = (typeof BASE_FILES)[number];
export type Sex = 'male' | 'female';
/** The female pelvis set (HRA Visible Human Female, fitted onto the Z-Anatomy body). */
export const FEMALE_FILES = ['female-bones', 'female-organs', 'female-ligaments', 'female-vessels'] as const;
/** Head and neck files load first; the body-* files hold the rest of the body and load when the whole body is shown. */
export const FILES = [...BASE_FILES, ...BASE_FILES.map((f) => `body-${f}` as const), ...FEMALE_FILES] as const;
export type ModelFile = BaseFile | `body-${BaseFile}` | (typeof FEMALE_FILES)[number];
export const isFemaleFile = (f: ModelFile) => f.startsWith('female-');
/** Files outside the head and neck set: they load when the whole body is shown. */
export const isBodyFile = (f: ModelFile) => f.startsWith('body-') || isFemaleFile(f);
export const baseFile = (f: ModelFile) => f.replace(/^(body|female)-/, '') as BaseFile;

export const SUPPORTED_FORMAT = 2;

/** Official names for a source mesh, matched to the FMA by name (scripts/mesh-names.py). Display and search only. */
export interface MeshName { fma: string; name: string; latin?: string; ta98?: string; latin_alt?: string[]; method: string; status: 'candidate' | 'verified' }
export interface MeshNames { source?: unknown; names: Record<string, MeshName> }

export interface PartLabel { label: string; status: 'candidate' | 'verified'; by: string; note?: string }
export interface PartLabels { labels: Record<string, PartLabel>; suggestions: Record<string, string[]> }

/** "Facial nerve (VII).l#3" -> "Facial nerve (VII)#3": the key a piece label is stored under (both sides). */
export const pieceKey = (id: string) => id.replace(/\.(l|r)(#\d+)$/, '$2');
export const sourceBase = (id: string) => id.replace(/#\d+$/, '').replace(/\.(l|r)$/, '');
export const pieceNumber = (id: string) => Number(id.match(/#(\d+)$/)?.[1] ?? 0);

export interface Dataset {
  nodes: Map<string, GraphNode>;
  edges: GraphEdge[];
  out: Map<string, GraphEdge[]>;
  in: Map<string, GraphEdge[]>;
  sources: Map<string, Source>;
  meshLinks: Map<string, MeshLink>;
  meshesByNode: Map<string, string[]>;
  derivedFromParts: Set<string>; // nodes drawn from their dataset parts' meshes
  meshes: Map<string, MeshInfo>;
  groups: Map<Layer, string[]>; // groups per layer, in rule order
  pieces: Map<string, string[]>; // source mesh -> its pieces, largest first
  partLabels: PartLabels;
  meshNames: Map<string, MeshName>; // by source mesh name (no side or piece suffix)
  latinByNode: Map<string, MeshName>; // dataset node -> FMA names, where a mesh name matched the node's own FMA id
  unmapped: { node: string; name: string; subtype: string | null }[];
  pins: import('./pins').Pins; // landmark pins in use, by node and side
  pinFile: import('./pins').Pins; // the repo's pins (data/landmarks.json)
  meshReviews: Record<string, MeshReview>; // the repo's mesh label reviews (data/mesh-reviews.json)
  meshSource: { repo: string; commit: string };
  sex: Sex; // which body the meshes are for
  hiddenBySex: Set<string>; // meshes of the other body, left out of this one
  otherSexNodes: Set<string>; // structures with meshes only in the other body (the uterus, when male)
  raw: Parameters<typeof buildDataset>; // the inputs, to build the other body from
}

async function getJSON<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export function buildDataset(
  graph: { format_version: number; nodes: GraphNode[]; edges: GraphEdge[]; sources: Source[] },
  meshMap: { source: { repo: string; commit: string }; meshes: Record<string, MeshLink> },
  meshes: MeshInfo[],
  gaps: { unmapped: Dataset['unmapped'] },
  partLabels: PartLabels = { labels: {}, suggestions: {} },
  meshNames: MeshNames = { names: {} },
  sex: Sex = 'male',
): Dataset {
  const raw = [graph, meshMap, meshes, gaps, partLabels, meshNames, sex] as Parameters<typeof buildDataset>;
  const hiddenBySex = new Set(meshes.filter((m) => m.sex && m.sex !== sex).map((m) => m.id));
  meshes = meshes.filter((m) => !hiddenBySex.has(m.id));
  if (graph.format_version !== SUPPORTED_FORMAT) {
    throw new Error(`graph.json format_version ${graph.format_version} is not supported (expected ${SUPPORTED_FORMAT}).`);
  }
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const latin = latinByNode(nodes, meshNames);
  // Latin names are accepted as typed answers.
  setAltNames(new Map([...latin].map(([id, m]) => [id, [m.latin, ...(m.latin_alt ?? [])].filter((x): x is string => !!x)])));
  const out = new Map<string, GraphEdge[]>();
  const inc = new Map<string, GraphEdge[]>();
  for (const e of graph.edges) {
    if (!out.has(e.from)) out.set(e.from, []);
    if (!inc.has(e.to)) inc.set(e.to, []);
    out.get(e.from)!.push(e);
    inc.get(e.to)!.push(e);
  }
  const meshLinks = new Map<string, MeshLink>();
  const meshesByNode = new Map<string, string[]>();
  const otherSexNodes = new Set<string>();
  for (const [mesh, link] of Object.entries(meshMap.meshes)) {
    if (link.mapping_status === 'rejected') continue;
    if (hiddenBySex.has(mesh)) { otherSexNodes.add(link.node); continue; }
    if (!nodes.has(link.node)) throw new Error(`mesh-map: ${mesh} points to unknown node ${link.node}`);
    meshLinks.set(mesh, link);
    if (!meshesByNode.has(link.node)) meshesByNode.set(link.node, []);
    meshesByNode.get(link.node)!.push(mesh);
  }
  // A structure with no mesh of its own is drawn from the meshes of its dataset parts (part_of),
  // e.g. the digastric from its two bellies. Its mesh links stay with the parts.
  const derivedFromParts = new Set<string>();
  const partsMeshes = (id: string, seen: Set<string>): string[] => {
    if (meshesByNode.has(id)) return meshesByNode.get(id)!;
    if (seen.has(id)) return [];
    seen.add(id);
    return (inc.get(id) ?? []).filter((e) => e.type === 'part_of' && e.status !== 'rejected').flatMap((e) => partsMeshes(e.from, seen));
  };
  for (const id of nodes.keys()) {
    if (meshesByNode.has(id)) continue;
    const ms = [...new Set(partsMeshes(id, new Set()))];
    if (ms.length) { meshesByNode.set(id, ms); derivedFromParts.add(id); }
  }
  for (const id of meshesByNode.keys()) otherSexNodes.delete(id);
  // A whole drawn from parts that only the other body has (the uterus from its body, fundus and cervix).
  for (const id of nodes.keys()) {
    if (meshesByNode.has(id) || otherSexNodes.has(id)) continue;
    const parts = (inc.get(id) ?? []).filter((e) => e.type === 'part_of' && e.status !== 'rejected').map((e) => e.from);
    if (parts.length && parts.some((p) => otherSexNodes.has(p)) && parts.every((p) => otherSexNodes.has(p) || !meshesByNode.has(p))) otherSexNodes.add(id);
  }
  return {
    derivedFromParts,
    nodes, edges: graph.edges, out, in: inc,
    sources: new Map(graph.sources.map((s) => [s.id, s])),
    meshLinks, meshesByNode,
    meshes: new Map(meshes.map((m) => [m.id, m])),
    groups: groupsByLayer(meshes),
    pieces: piecesBySource(meshes),
    partLabels,
    meshNames: new Map(Object.entries(meshNames.names)),
    latinByNode: latin,
    unmapped: gaps.unmapped.filter((u) => !meshesByNode.has(u.node) && !otherSexNodes.has(u.node)),
    pins: {},
    pinFile: {},
    meshReviews: {},
    meshSource: meshMap.source,
    sex, hiddenBySex, otherSexNodes, raw,
  };
}

function latinByNode(nodes: Map<string, GraphNode>, meshNames: MeshNames) {
  const byFma = new Map(Object.values(meshNames.names).map((n) => [n.fma, n]));
  const out = new Map<string, MeshName>();
  for (const n of nodes.values()) {
    const m = n.xrefs?.fma ? byFma.get(n.xrefs.fma) : undefined;
    if (m) out.set(n.id, m);
  }
  return out;
}

function piecesBySource(meshes: MeshInfo[]) {
  const p = new Map<string, string[]>();
  for (const m of meshes) if (m.parent) p.set(m.parent, [...(p.get(m.parent) ?? []), m.id]);
  for (const v of p.values()) v.sort((a, b) => pieceNumber(a) - pieceNumber(b));
  return p;
}

function groupsByLayer(meshes: MeshInfo[]) {
  const g = new Map<Layer, string[]>();
  for (const m of meshes) {
    if (!g.has(m.layer)) g.set(m.layer, []);
    if (!g.get(m.layer)!.includes(m.group)) g.get(m.layer)!.push(m.group);
  }
  return g;
}

export async function loadDataset(): Promise<Dataset> {
  const base = import.meta.env.BASE_URL;
  const [graph, meshMap, meshes, gaps, labels, names, pinFile, reviews] = await Promise.all([
    getJSON<Parameters<typeof buildDataset>[0]>(`${base}data/graph.json`),
    getJSON<Parameters<typeof buildDataset>[1]>(`${base}data/mesh-map.json`),
    getJSON<MeshInfo[]>(`${base}models/head-neck/meshes.json`),
    getJSON<Parameters<typeof buildDataset>[3]>(`${base}data/mesh-gaps.json`),
    getJSON<PartLabels>(`${base}data/part-labels.json`),
    getJSON<MeshNames>(`${base}data/mesh-names.json`).catch(() => ({ names: {} })),
    getJSON<import('./pins').PinFile>(`${base}data/landmarks.json`).catch(() => ({ pins: {} })),
    getJSON<{ reviews: Record<string, MeshReview> }>(`${base}data/mesh-reviews.json`).catch(() => ({ reviews: {} })),
  ]);
  // The female pelvis set: its own meshes and mesh links, and the Z-Anatomy meshes only the male body has.
  const female = await getJSON<FemaleMap>(`${base}data/female-mesh-map.json`).catch(() => null);
  const femaleMeshes = female ? await getJSON<MeshInfo[]>(`${base}models/female/meshes.json`).catch(() => []) : [];
  const merged = female ? mergeFemale(meshMap, meshes, female, femaleMeshes) : { meshMap, meshes };
  return { ...buildDataset(graph, merged.meshMap, merged.meshes, gaps, labels, names), pinFile: pinFile.pins, meshReviews: reviews.reviews };
}

/** A person's check of the mesh drawn for a structure: right, or wrong with a note. */
export interface MeshReview { status: 'verified' | 'wrong'; by?: string; on?: string; note?: string }

export interface FemaleMap { source: unknown; male_only: string[]; meshes: Record<string, MeshLink> }

/** Adds the female pelvis set to the Z-Anatomy mesh list and map, and marks the male-only meshes. */
export function mergeFemale(
  meshMap: { source: { repo: string; commit: string }; meshes: Record<string, MeshLink> },
  meshes: MeshInfo[], female: FemaleMap, femaleMeshes: MeshInfo[],
) {
  const male = new Set(female.male_only);
  return {
    meshMap: { ...meshMap, meshes: { ...meshMap.meshes, ...female.meshes } },
    meshes: [...meshes.map((m) => (male.has(m.parent ?? m.id) ? { ...m, sex: 'male' as const } : m)), ...femaleMeshes],
  };
}

/** The same dataset for the other body. */
export function datasetForSex(ds: Dataset, sex: Sex): Dataset {
  if (ds.sex === sex) return ds;
  const r = [...ds.raw] as Parameters<typeof buildDataset>;
  r[6] = sex;
  return { ...buildDataset(...r), pinFile: ds.pinFile, meshReviews: ds.meshReviews };
}

/** Is `node` the target, or a branch or part of it (directly or further down)? */
export function isWithin(ds: Dataset, node: string, target: string): 'exact' | 'part' | null {
  if (node === target) return 'exact';
  const seen = new Set<string>([node]);
  let frontier = [node];
  while (frontier.length) {
    const next: string[] = [];
    for (const n of frontier) {
      for (const e of ds.out.get(n) ?? []) {
        if ((e.type === 'branch_of' || e.type === 'part_of') && !seen.has(e.to)) {
          if (e.to === target) return 'part';
          seen.add(e.to);
          next.push(e.to);
        }
      }
    }
    frontier = next;
  }
  return null;
}

// Each edge is stored in one direction and reads as "from <type> to".
// These phrases word it from either end for the info panel.
const PHRASES: Record<string, [string, string]> = {
  innervated_by: ['Innervated by', 'Innervates'],
  passes_through: ['Passes through', 'Transmits'],
  part_of: ['Part of', 'Has part'],
  branch_of: ['Branch of', 'Branches'],
  member_of_system: ['Systems', 'Members'],
  affects: ['Affects', 'Affected by'],
  supplied_by: ['Arterial supply', 'Supplies'],
  arterial_supply: ['Arterial supply', 'Supplies'],
  tributary_of: ['Drains into', 'Tributaries'],
  lymphatic_drainage: ['Lymph drains to', 'Receives lymph from'],
  drained_by: ['Drained by', 'Drains'],
  located_in: ['Located in', 'Contains'],
  venous_drainage: ['Venous drainage', 'Drains'],
  has_function: ['Function', 'Carried out by'],
  origin: ['Origin', 'Origin of'],
  continuous_with: ['Continuous with', 'Continuous with'],
  articulates_with: ['Articulates with', 'Articulates with'],
  insertion: ['Insertion', 'Insertion of'],
};
export function edgePhrase(type: string, outgoing: boolean): string {
  const p = PHRASES[type];
  if (p) return outgoing ? p[0] : p[1];
  return outgoing ? type.replace(/_/g, ' ') : `(inverse) ${type.replace(/_/g, ' ')}`;
}

export function attrLabel(key: string): string {
  const s = key.replace(/_/g, ' ');
  return s[0].toUpperCase() + s.slice(1);
}

export function attrValue(v: unknown): string {
  if (Array.isArray(v)) return v.map(attrValue).join(', ');
  if (v && typeof v === 'object') return Object.entries(v).map(([k, x]) => `${k}: ${attrValue(x)}`).join('; ');
  return String(v);
}

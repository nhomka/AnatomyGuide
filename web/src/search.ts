// Search across dataset structures and every mesh on the model, by English name,
// dataset synonym, CN number or Latin (TA98, via the FMA). Pure, for unit tests.
import { sourceBase, type Dataset, type GraphNode, type MeshName } from './data';
import { names, normalize } from './answers';

export type SearchHit =
  | { kind: 'node'; node: GraphNode; latin?: string }
  | { kind: 'mesh'; base: string; mesh: string; official?: MeshName };

const has = (q: string, xs: (string | undefined)[]) => xs.some((x) => x && normalize(x).includes(q));

export function search(ds: Dataset, query: string, limit = 15): SearchHit[] {
  const q = normalize(query);
  if (!q) return [];
  const nodes: SearchHit[] = [...ds.meshesByNode.keys(), ...[...ds.nodes.values()].filter((n) => n.kind === 'pathology').map((n) => n.id)]
    .map((id) => ds.nodes.get(id)!)
    .filter((n) => has(q, names(n)))
    .sort((a, b) => rank(q, a.name) - rank(q, b.name) || a.name.localeCompare(b.name))
    .map((node) => ({ kind: 'node', node, latin: ds.latinByNode.get(node.id)?.latin }));
  // Meshes not linked to the dataset, one hit per source mesh (both sides, all pieces).
  const bases = new Map<string, string>();
  for (const id of ds.meshes.keys()) {
    if (ds.meshLinks.has(id)) continue;
    const b = sourceBase(id);
    if (!bases.has(b) || /\.l(#1)?$/.test(id)) bases.set(b, id);
  }
  const meshes: SearchHit[] = [...bases]
    .map(([base, mesh]) => ({ base, mesh, official: ds.meshNames.get(base) }))
    .filter((m) => has(q, [m.base, m.official?.name, m.official?.latin, ...(m.official?.latin_alt ?? [])]))
    .sort((a, b) => rank(q, a.base) - rank(q, b.base) || a.base.localeCompare(b.base))
    .map((m) => ({ kind: 'mesh', ...m }));
  return [...nodes, ...meshes].slice(0, limit);
}

/** Names that start with the query come first. */
function rank(q: string, name: string) {
  return normalize(name).startsWith(q) ? 0 : 1;
}

// Cross-sections of the model: where a mesh meets an axis-aligned plane.
// Pure geometry, kept free of React and the scene so it can be unit tested.
// The viewer clips each mesh at the plane and fills the hole with the cap built here,
// so the cut face shows solid, pickable areas rather than hollow shells.
import { ShapeUtils, Vector2 } from 'three';

export type Axis = 'axial' | 'coronal' | 'sagittal';
export const AXES: Axis[] = ['axial', 'coronal', 'sagittal'];

/** World axis each plane is perpendicular to (+x model's left, +y up, +z front). */
export const AXIS_INDEX: Record<Axis, 0 | 1 | 2> = { sagittal: 0, axial: 1, coronal: 2 };
/** The two world axes that span the plane, as (u, v). */
export const PLANE_UV: Record<Axis, [0 | 1 | 2, 0 | 1 | 2]> = { axial: [0, 2], coronal: [0, 1], sagittal: [2, 1] };

/**
 * A slice: the plane's axis, its level along that axis (metres, model space), and which side is cut away.
 * remove = 1 cuts away the positive side (above, in front, the body's left); -1 the other side.
 */
export interface Slice { axis: Axis; pos: number; remove: 1 | -1 }

export interface Section {
  loops: number[][]; // closed outlines, each [u0, v0, u1, v1, ...] without the first point repeated
  open: number[][]; // outlines that don't close (the mesh has a hole there): drawn, not filled
}

const Q = 1e6; // endpoint keys are rounded to a micrometre
const OFF = 8e6;
const key = (u: number, v: number) => Math.round(u * Q + OFF) * 16777216 + Math.round(v * Q + OFF);

/**
 * Intersects a triangle mesh with the plane `coord[axis] = level`.
 * `pos` holds world-space xyz per vertex; `index` holds triangle vertex indices (or null for a non-indexed mesh).
 * Outline pieces are chained by their rounded endpoints, so seams where vertices are duplicated still join.
 */
export function sectionTriangles(pos: ArrayLike<number>, index: ArrayLike<number> | null, axis: 0 | 1 | 2, level: number, uv: [number, number], closeGap = 0.0008): Section {
  const [ua, va] = uv;
  // Nudge the plane off any vertex that lies exactly on it (quantized meshes sit on a grid), so seams can't split an outline.
  level += 1.37e-7;
  const triCount = index ? index.length / 3 : pos.length / 9;
  const pts = new Map<number, [number, number]>();
  const adj = new Map<number, number[]>();
  const seen = new Set<string>();
  // Canonical order of an edge's ends, so both triangles sharing it compute the same point.
  const less = (a: number, b: number) => {
    for (let k = 0; k < 3; k++) { const d = pos[a * 3 + k] - pos[b * 3 + k]; if (d) return d < 0; }
    return a < b;
  };
  const edgePoint = (a: number, b: number): number => {
    if (!less(a, b)) [a, b] = [b, a];
    const da = pos[a * 3 + axis] - level, db = pos[b * 3 + axis] - level;
    const t = da / (da - db);
    const u = pos[a * 3 + ua] + t * (pos[b * 3 + ua] - pos[a * 3 + ua]);
    const v = pos[a * 3 + va] + t * (pos[b * 3 + va] - pos[a * 3 + va]);
    const k = key(u, v);
    if (!pts.has(k)) pts.set(k, [u, v]);
    return k;
  };
  const link = (k1: number, k2: number) => {
    if (k1 === k2) return;
    const id = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
    if (seen.has(id)) return; // the same piece twice (a doubled face)
    seen.add(id);
    (adj.get(k1) ?? adj.set(k1, []).get(k1)!).push(k2);
    (adj.get(k2) ?? adj.set(k2, []).get(k2)!).push(k1);
  };
  for (let t = 0; t < triCount; t++) {
    const a = index ? index[t * 3] : t * 3, b = index ? index[t * 3 + 1] : t * 3 + 1, c = index ? index[t * 3 + 2] : t * 3 + 2;
    // A vertex exactly on the plane counts as above it, so no edge ends on the plane.
    const sa = pos[a * 3 + axis] >= level, sb = pos[b * 3 + axis] >= level, sc = pos[c * 3 + axis] >= level;
    if (sa === sb && sb === sc) continue;
    const ks: number[] = [];
    if (sa !== sb) ks.push(edgePoint(a, b));
    if (sb !== sc) ks.push(edgePoint(b, c));
    if (sc !== sa) ks.push(edgePoint(c, a));
    link(ks[0], ks[1]);
  }
  return chain(pts, adj, closeGap);
}

/** Walks the outline graph into loops and open chains, then closes small gaps. */
function chain(pts: Map<number, [number, number]>, adj: Map<number, number[]>, closeGap: number): Section {
  const used = new Set<string>();
  const ek = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const walk = (start: number): number[] => {
    const path = [start];
    let cur = start;
    for (;;) {
      const next = (adj.get(cur) ?? []).find((n) => !used.has(ek(cur, n)));
      if (next === undefined) break;
      used.add(ek(cur, next));
      if (next === start) { path.push(start); break; }
      path.push(next);
      cur = next;
    }
    return path;
  };
  const chains: number[][] = [];
  // Open ends first, so a chain is walked from one end to the other.
  for (const [k, ns] of adj) if (ns.length % 2 === 1 && ns.some((n) => !used.has(ek(k, n)))) chains.push(walk(k));
  for (const [k, ns] of adj) while (ns.some((n) => !used.has(ek(k, n)))) chains.push(walk(k));

  const loops: number[][] = [];
  let open: number[][] = [];
  const flat = (ks: number[]) => ks.flatMap((k) => pts.get(k)!);
  for (const c of chains) {
    if (c.length > 3 && c[0] === c[c.length - 1]) loops.push(flat(c.slice(0, -1)));
    else if (c.length > 1) open.push(flat(c));
  }
  // Join open chains whose ends nearly meet (small cracks in the mesh), then close any that end where they began.
  const d2 = (a: number[], i: number, b: number[], j: number) => (a[i] - b[j]) ** 2 + (a[i + 1] - b[j + 1]) ** 2;
  const g2 = closeGap * closeGap;
  let joined = true;
  while (joined && open.length > 1) {
    joined = false;
    outer: for (let i = 0; i < open.length; i++) {
      for (let j = 0; j < open.length; j++) {
        if (i === j) continue;
        const a = open[i], b = open[j];
        const ae = a.length - 2, be = b.length - 2;
        let merged: number[] | null = null;
        if (d2(a, ae, b, 0) < g2) merged = [...a, ...b];
        else if (d2(a, ae, b, be) < g2) merged = [...a, ...reversePts(b)];
        if (merged) { open = open.filter((_, k) => k !== i && k !== j); open.push(merged); joined = true; break outer; }
      }
    }
  }
  const stillOpen: number[][] = [];
  for (const c of open) {
    const n = c.length - 2;
    if (c.length >= 6 && d2(c, 0, c, n) < g2) loops.push(c.slice(0, n)); else stillOpen.push(c);
  }
  return { loops, open: stillOpen };
}

function reversePts(a: number[]) {
  const out: number[] = [];
  for (let i = a.length - 2; i >= 0; i -= 2) out.push(a[i], a[i + 1]);
  return out;
}

/** Signed area of a loop (shoelace). */
export function loopArea(l: number[]) {
  let s = 0;
  for (let i = 0, n = l.length; i < n; i += 2) {
    const j = (i + 2) % n;
    s += l[i] * l[j + 1] - l[j] * l[i + 1];
  }
  return s / 2;
}

function inside(l: number[], u: number, v: number) {
  let c = false;
  for (let i = 0, j = l.length - 2; i < l.length; j = i, i += 2) {
    if ((l[i + 1] > v) !== (l[j + 1] > v) && u < ((l[j] - l[i]) * (v - l[i + 1])) / (l[j + 1] - l[i + 1]) + l[i]) c = !c;
  }
  return c;
}

/** Filled area of a section, holes subtracted (even-odd nesting). */
export function sectionArea(s: Section) {
  const depth = nesting(s.loops);
  return s.loops.reduce((a, l, i) => a + (depth[i] % 2 ? -1 : 1) * Math.abs(loopArea(l)), 0);
}

function nesting(loops: number[][]) {
  return loops.map((l, i) => loops.reduce((d, m, j) => d + (j !== i && inside(m, l[0], l[1]) ? 1 : 0), 0));
}

/**
 * Triangulates the filled part of a section: loops at even nesting depth are outlines,
 * the loops directly inside them are holes. Returns flat [u, v] points and triangle indices.
 */
export function triangulateSection(s: Section): { uv: number[]; tris: number[] } {
  const depth = nesting(s.loops);
  const uv: number[] = [];
  const tris: number[] = [];
  const toV = (l: number[]) => { const out: Vector2[] = []; for (let i = 0; i < l.length; i += 2) out.push(new Vector2(l[i], l[i + 1])); return out; };
  s.loops.forEach((outer, i) => {
    if (depth[i] % 2) return;
    const holes = s.loops.filter((h, j) => depth[j] === depth[i] + 1 && inside(outer, h[0], h[1]));
    const contour = toV(outer);
    const holeV = holes.map(toV);
    let faces: number[][];
    try { faces = ShapeUtils.triangulateShape(contour, holeV); } catch { return; }
    const base = uv.length / 2;
    for (const p of [contour, ...holeV].flat()) uv.push(p.x, p.y);
    for (const f of faces) tris.push(base + f[0], base + f[1], base + f[2]);
  });
  return { uv, tris };
}

/** The plane's normal and constant in three.js terms: points with n·p + c >= 0 are kept. */
export function planeOf(s: Slice): { normal: [number, number, number]; constant: number } {
  const n: [number, number, number] = [0, 0, 0];
  n[AXIS_INDEX[s.axis]] = -s.remove;
  return { normal: n, constant: s.remove * s.pos };
}

/** Is a point on the cut-away side? */
export function isCutAway(s: Slice, p: { x: number; y: number; z: number }) {
  const c = [p.x, p.y, p.z][AXIS_INDEX[s.axis]];
  return s.remove === 1 ? c > s.pos : c < s.pos;
}

export const AXIS_NAME: Record<Axis, string> = { axial: 'Axial', coronal: 'Coronal', sagittal: 'Sagittal' };

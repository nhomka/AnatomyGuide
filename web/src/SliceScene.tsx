// The cutting plane inside the 3D scene: capped cut faces, the draggable plane frame,
// and aiming the plane through a quiz structure.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import type { CameraControls } from '@react-three/drei';
import * as THREE from 'three';
import { isBodyFile, isFemaleFile, type Dataset, type Layer } from './data';
import { isPin } from './pins';
import { useStore } from './store';
import { meshMode } from './meshMode';
import { AXES, AXIS_INDEX, PLANE_UV, sectionArea, sectionTriangles, triangulateSection, type Axis, type Section, type Slice } from './slice';
import type { Registry } from './Viewer';

/** Cut-face colours, one per layer (vessels split into arteries and veins), so a section reads at a glance. */
export const CAP_COLOR: Record<string, string> = {
  bones: '#efe5cc', muscles: '#a8433b', nerves: '#f5d000', arteries: '#ff4a3d', veins: '#3f6fe0',
  organs: '#d99079', senses: '#9cc8de', brain: '#d6b3be', ligaments: '#8fb0c8', lymphatics: '#5fb05a', vessels: '#ff4a3d',
};
export const CAP_LEGEND: [string, string][] = [
  ['Bone', CAP_COLOR.bones], ['Muscle', CAP_COLOR.muscles], ['Nerve', CAP_COLOR.nerves], ['Artery', CAP_COLOR.arteries], ['Vein', CAP_COLOR.veins],
  ['Organ', CAP_COLOR.organs], ['Eye and ear', CAP_COLOR.senses], ['Brain', CAP_COLOR.brain], ['Ligament', CAP_COLOR.ligaments], ['Lymphatic', CAP_COLOR.lymphatics],
];
const capColor = (ds: Dataset, id: string, layer: Layer) => {
  if (layer === 'vessels') return CAP_COLOR[ds.meshes.get(id)?.group === 'Veins' ? 'veins' : 'arteries'];
  return CAP_COLOR[layer] ?? '#cccccc';
};
// Small structures are drawn over bigger ones where cut faces overlap (a nerve inside a muscle).
const LAYER_RANK: Partial<Record<Layer, number>> = { bones: 1, muscles: 2, organs: 2, brain: 2, ligaments: 3, senses: 3, lymphatics: 4, vessels: 4, nerves: 5 };

export interface Cap { meshes: THREE.Mesh[]; lines: THREE.LineSegments[]; mat: THREE.MeshBasicMaterial; base: THREE.Color; area: number }
export type Caps = Map<string, Cap>;

// ---- World-space geometry, cached per mesh ----
interface World { pos: Float32Array; index: ArrayLike<number> | null; min: THREE.Vector3; max: THREE.Vector3 }
const worldCache = new WeakMap<THREE.Mesh, World>();
function world(m: THREE.Mesh): World {
  let w = worldCache.get(m);
  if (w) return w;
  m.updateWorldMatrix(true, false);
  const attr = m.geometry.attributes.position;
  const pos = new Float32Array(attr.count * 3);
  const v = new THREE.Vector3();
  const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (let i = 0; i < attr.count; i++) {
    v.fromBufferAttribute(attr, i).applyMatrix4(m.matrixWorld);
    pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
    min.min(v); max.max(v);
  }
  w = { pos, index: m.geometry.index ? m.geometry.index.array : null, min, max };
  worldCache.set(m, w);
  return w;
}

/** Cross-section of one structure's meshes at a plane; null where the plane misses it. */
export function sectionOf(meshes: THREE.Mesh[], axis: Axis, pos: number): Section[] {
  const a = AXIS_INDEX[axis];
  const out: Section[] = [];
  for (const m of meshes) {
    const w = world(m);
    if (pos < w.min.getComponent(a) || pos > w.max.getComponent(a)) continue;
    const s = sectionTriangles(w.pos, w.index, a, pos, PLANE_UV[axis]);
    if (s.loops.length || s.open.length) out.push(s);
  }
  return out;
}

/** The extent of the loaded model, so the plane can't be dragged off it. */
export function sliceBounds(ds: Dataset, wholeBody: boolean): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const m of ds.meshes.values()) {
    if (isPin(m.id) || (!wholeBody && (isBodyFile(m.file) || isFemaleFile(m.file)))) continue;
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], m.min[k]); max[k] = Math.max(max[k], m.max[k]); }
  }
  return { min, max };
}

/** Where a point of a section lies in the world. */
function toWorld(axis: Axis, level: number, u: number, v: number, out = new THREE.Vector3()) {
  const p = [0, 0, 0];
  p[AXIS_INDEX[axis]] = level; p[PLANE_UV[axis][0]] = u; p[PLANE_UV[axis][1]] = v;
  return out.set(p[0], p[1], p[2]);
}

/** Builds and keeps the cut faces in step with the plane, the layers and the loaded models. */
export function SliceCaps({ ds, registry, caps }: { ds: Dataset; registry: Registry; caps: Caps }) {
  const group = useRef<THREE.Group>(null);
  useEffect(() => {
    let raf = 0;
    const lineMat = new THREE.LineBasicMaterial({ color: '#111318', transparent: true, opacity: 0.55, fog: false });
    const clear = () => {
      for (const c of caps.values()) {
        for (const m of c.meshes) { m.geometry.dispose(); m.removeFromParent(); }
        for (const l of c.lines) { l.geometry.dispose(); l.removeFromParent(); (l.material as THREE.Material) !== lineMat && (l.material as THREE.Material).dispose(); }
        c.mat.dispose();
      }
      caps.clear();
    };
    const rebuild = () => {
      raf = 0;
      const t0 = performance.now();
      clear();
      const slice = useStore.getState().slice;
      const g = group.current;
      if (slice && g) {
        const a = AXIS_INDEX[slice.axis];
        for (const [id, e] of registry) {
          if (isPin(id) || meshMode(ds, id, e.layer) !== 'solid') continue;
          const info = ds.meshes.get(id);
          if (info && (slice.pos < info.min[a] - 0.002 || slice.pos > info.max[a] + 0.002)) continue;
          const sections = sectionOf(e.meshes, slice.axis, slice.pos);
          if (!sections.length) continue;
          const base = new THREE.Color(capColor(ds, id, e.layer));
          const rank = LAYER_RANK[e.layer] ?? 2;
          const mat = new THREE.MeshBasicMaterial({ color: base.clone(), side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -rank, polygonOffsetUnits: -4 * rank });
          const level = slice.pos + slice.remove * 0.00008 * rank; // just on the cut-away side, so the cap covers the clipped edge
          const cap: Cap = { meshes: [], lines: [], mat, base, area: 0 };
          const v = new THREE.Vector3();
          for (const s of sections) {
            cap.area += sectionArea(s);
            const { uv, tris } = triangulateSection(s);
            if (tris.length) {
              const p = new Float32Array((uv.length / 2) * 3);
              for (let i = 0; i < uv.length / 2; i++) { toWorld(slice.axis, level, uv[i * 2], uv[i * 2 + 1], v); p[i * 3] = v.x; p[i * 3 + 1] = v.y; p[i * 3 + 2] = v.z; }
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
              geo.setIndex(tris);
              geo.computeBoundingSphere();
              const mesh = new THREE.Mesh(geo, mat);
              mesh.userData = { meshId: id, cap: true };
              mesh.renderOrder = 1;
              g.add(mesh);
              cap.meshes.push(mesh);
            }
            // Outlines: every closed loop, plus open ones (a mesh with a hole there) in the structure's colour.
            const seg = (loops: number[][], closed: boolean) => {
              const pts: number[] = [];
              for (const l of loops) {
                const n = l.length / 2;
                for (let i = 0; i < (closed ? n : n - 1); i++) {
                  const j = (i + 1) % n;
                  toWorld(slice.axis, level, l[i * 2], l[i * 2 + 1], v); pts.push(v.x, v.y, v.z);
                  toWorld(slice.axis, level, l[j * 2], l[j * 2 + 1], v); pts.push(v.x, v.y, v.z);
                }
              }
              if (!pts.length) return;
              const geo = new THREE.BufferGeometry();
              geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
              const line = new THREE.LineSegments(geo, closed ? lineMat : new THREE.LineBasicMaterial({ color: base, fog: false }));
              line.raycast = () => {}; // outlines are never picked
              line.renderOrder = 2;
              g.add(line);
              cap.lines.push(line);
            };
            seg(s.loops, true);
            seg(s.open, false);
          }
          caps.set(id, cap);
        }
      }
      if (import.meta.env.DEV) console.debug(`[slice] ${caps.size} cut faces in ${Math.round(performance.now() - t0)} ms`);
      useStore.setState((s) => ({ capsVersion: s.capsVersion + 1 }));
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(rebuild); };
    schedule();
    const unsub = useStore.subscribe((s, p) => {
      if (s.slice !== p.slice || s.layers !== p.layers || s.hiddenGroups !== p.hiddenGroups || s.hiddenMeshes !== p.hiddenMeshes
        || s.isolated !== p.isolated || s.modelsLoaded !== p.modelsLoaded) schedule();
    });
    return () => { unsub(); cancelAnimationFrame(raf); clear(); lineMat.dispose(); };
  }, [ds, registry, caps]);
  return <group ref={group} />;
}

/** The plane's outline. Drag its frame to move the plane along its axis. */
export function SliceFrame({ ds, controls }: { ds: Dataset; controls: React.RefObject<CameraControls | null> }) {
  const slice = useStore((s) => s.slice);
  const wholeBody = useStore((s) => s.wholeBody);
  const bounds = useMemo(() => sliceBounds(ds, wholeBody), [ds, wholeBody]);
  const [hot, setHot] = useState(false);
  const drag = useRef<{ plane: THREE.Plane } | null>(null);
  const { camera, gl } = useThree();
  if (!slice) return null;
  const a = AXIS_INDEX[slice.axis];
  const [ua, va] = PLANE_UV[slice.axis];
  const pad = 0.04;
  const u0 = bounds.min[ua] - pad, u1 = bounds.max[ua] + pad, v0 = bounds.min[va] - pad, v1 = bounds.max[va] + pad;
  const thick = Math.max(0.004, (u1 - u0 + v1 - v0) * 0.006);
  const bar = (uc: number, vc: number, us: number, vs: number) => {
    const p = toWorld(slice.axis, slice.pos, uc, vc);
    const size = [thick, thick, thick];
    size[ua] = us; size[va] = vs;
    return { p, size: size as [number, number, number] };
  };
  const bars = [
    bar((u0 + u1) / 2, v0, u1 - u0 + thick, thick), bar((u0 + u1) / 2, v1, u1 - u0 + thick, thick),
    bar(u0, (v0 + v1) / 2, thick, v1 - v0), bar(u1, (v0 + v1) / 2, thick, v1 - v0),
  ];
  const axisVec = new THREE.Vector3(); axisVec.setComponent(a, 1);
  const down = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    // Drag on a plane that contains the slice axis and faces the camera, and read the level off the axis.
    const view = new THREE.Vector3(); camera.getWorldDirection(view);
    const n = new THREE.Vector3().crossVectors(axisVec, new THREE.Vector3().crossVectors(view, axisVec)).normalize();
    if (n.lengthSq() < 1e-6) return; // looking straight down the axis: nothing to drag along
    drag.current = { plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, e.point) };
    if (controls.current) controls.current.enabled = false;
    (e.target as unknown as Element).setPointerCapture(e.pointerId);
  };
  const move = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    e.stopPropagation();
    const hit = e.ray.intersectPlane(drag.current.plane, new THREE.Vector3());
    if (!hit) return;
    const s = useStore.getState().slice;
    if (!s) return;
    const pos = Math.min(bounds.max[a], Math.max(bounds.min[a], hit.getComponent(a)));
    useStore.getState().set({ slice: { ...s, pos: Math.round(pos * 10000) / 10000 } });
  };
  const up = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    drag.current = null;
    if (controls.current) controls.current.enabled = true;
    (e.target as unknown as Element).releasePointerCapture(e.pointerId);
  };
  return (
    <group>
      {bars.map((b, i) => (
        <mesh key={i} position={b.p} renderOrder={20}
          onPointerDown={down} onPointerMove={move} onPointerUp={up}
          onPointerOver={(e) => { e.stopPropagation(); setHot(true); gl.domElement.style.cursor = 'grab'; }}
          onPointerOut={() => { setHot(false); gl.domElement.style.cursor = ''; }}>
          <boxGeometry args={b.size} />
          <meshBasicMaterial color={hot ? '#7fe0ff' : '#3fa9d6'} transparent opacity={hot ? 0.95 : 0.6} depthTest={false} fog={false} />
        </mesh>
      ))}
    </group>
  );
}

const fovFactor = 2 * Math.tan((35 / 2) * Math.PI / 180);

/** Looks straight at the cut face, as a scan is shown: axial from the feet with the front up, coronal from the front, sagittal from the left. */
export function faceCut(controls: CameraControls, slice: Slice, center: THREE.Vector3, size: number) {
  const d = size / fovFactor;
  const dir = new THREE.Vector3(); dir.setComponent(AXIS_INDEX[slice.axis], slice.remove);
  const p = center.clone().addScaledVector(dir, d);
  // Looking along the vertical: tip the camera a hair so the front of the body is at the top of the screen.
  if (slice.axis === 'axial') p.z -= slice.remove * d * 0.002;
  controls.setLookAt(p.x, p.y, p.z, center.x, center.y, center.z, true);
  controls.normalizeRotations(); // take the short way round, however many turns the user has spun
}

/** Centre and size of a set of cut faces. */
export function capsBox(caps: Caps, ids?: Iterable<string>): THREE.Box3 {
  const box = new THREE.Box3();
  for (const id of ids ?? caps.keys()) for (const m of caps.get(id)?.meshes ?? []) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox!); }
  return box;
}

const MIN_AREA = 2e-6; // 2 mm²: anything smaller is too fiddly to click

/**
 * Picks a plane through a structure where its cut face is a fair size:
 * a random one of its meshes (one side of a pair), tried at a few levels on each allowed axis.
 */
export function aimThrough(meshes: THREE.Mesh[][], axisPref: Axis | 'any', rand: () => number): { slice: Slice; center: THREE.Vector3; size: number; area: number } | null {
  const pick = meshes[Math.floor(rand() * meshes.length)];
  if (!pick?.length) return null;
  const axes = axisPref === 'any' ? [...AXES].sort(() => rand() - 0.5) : [axisPref];
  let best: { slice: Slice; sections: Section[]; area: number } | null = null;
  outer: for (const axis of axes) {
    const a = AXIS_INDEX[axis];
    let lo = Infinity, hi = -Infinity;
    for (const m of pick) { const w = world(m); lo = Math.min(lo, w.min.getComponent(a)); hi = Math.max(hi, w.max.getComponent(a)); }
    for (const f of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
      const pos = lo + f * (hi - lo);
      const sections = sectionOf(pick, axis, pos);
      const area = sections.reduce((s, x) => s + sectionArea(x), 0);
      const remove: 1 | -1 = axis === 'axial' ? -1 : 1;
      if (!best || area > best.area) best = { slice: { axis, pos: Math.round(pos * 10000) / 10000, remove }, sections, area };
      if (area >= MIN_AREA) break outer;
    }
  }
  if (!best || best.area <= 0) return null;
  // Centre of the cut face.
  let su = 0, sv = 0, n = 0, uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  for (const s of best.sections) for (const l of s.loops) for (let i = 0; i < l.length; i += 2) {
    su += l[i]; sv += l[i + 1]; n++;
    uMin = Math.min(uMin, l[i]); uMax = Math.max(uMax, l[i]); vMin = Math.min(vMin, l[i + 1]); vMax = Math.max(vMax, l[i + 1]);
  }
  return { slice: best.slice, center: toWorld(best.slice.axis, best.slice.pos, su / n, sv / n), size: Math.max(uMax - uMin, vMax - vMin), area: best.area };
}

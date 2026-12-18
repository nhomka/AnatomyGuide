import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { CameraControls, useGLTF } from '@react-three/drei';
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { PIN_RADIUS, isPin, type Vec3 } from './pins';
import * as THREE from 'three';
import { FILES, baseFile, isBodyFile, isFemaleFile, type BaseFile, type Dataset, type Layer, type ModelFile } from './data';
import { useStore, type LayerMode } from './store';
import { useStudy } from './study';
import { MASTERY_COLOR, masteryByNode, type Level } from './progress';

const BASE = import.meta.env.BASE_URL;
// Where each layer's GLB is served. A host that can't serve .glb next to the page
// (the hosted preview) supplies data/model-urls.json to point elsewhere.
const modelUrls: Partial<Record<ModelFile, string>> = {};
export async function loadModelUrls() {
  try {
    const res = await fetch(`${BASE}data/model-urls.json`);
    if (res.ok) Object.assign(modelUrls, await res.json());
  } catch { /* optional file */ }
}
const url = (l: ModelFile) => modelUrls[l] ?? (isFemaleFile(l) ? `${BASE}models/female/${baseFile(l)}.glb`
  : isBodyFile(l) ? `${BASE}models/body/${baseFile(l)}.glb` : `${BASE}models/head-neck/${l}.glb`);

const LAYER_COLOR: Record<BaseFile, string> = {
  bones: '#e9e1cf', muscles: '#b8524a', nerves: '#f2cf3a', vessels: '#c0392b',
  organs: '#d99a86', ligaments: '#9fb6c9', lymphatics: '#6fae6a',
};
const HL = { piece: new THREE.Color('#ff9f1a'), selected: new THREE.Color('#2f7dff'), hover: new THREE.Color('#5a5a5a'), wrong: new THREE.Color('#ff2d2d'), answer: new THREE.Color('#18c964') };

// These hold the head and neck essentials; vessels, ligaments and lymphatics load when first shown.
const ALWAYS_LOAD: BaseFile[] = ['bones', 'muscles', 'nerves', 'organs'];

interface Entry { meshes: THREE.Mesh[]; layer: Layer; materials: THREE.MeshStandardMaterial[]; base?: THREE.Color[] }
export type Registry = Map<string, Entry>;

function FileModel({ file, ds, registry }: { file: ModelFile; ds: Dataset; registry: Registry }) {
  const gltf = useGLTF(url(file), false, true);
  const scene = useMemo(() => {
    const root = gltf.scene;
    root.traverse((o) => {
      const id = o.userData?.za_name as string | undefined;
      if (!id) return;
      // A mesh of the other body (the male organs, when the female pelvis is shown) stays out of sight and out of picking.
      if (ds.hiddenBySex.has(id)) { o.visible = false; registry.delete(id); return; }
      o.visible = true;
      const meshes: THREE.Mesh[] = [];
      o.traverse((m) => { if ((m as THREE.Mesh).isMesh) meshes.push(m as THREE.Mesh); });
      const materials = meshes.map((m) => {
        // Keep Z-Anatomy's own colour (eyeballs, cartilage, etc.); fall back to the layer colour.
        const orig = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial | undefined;
        const color = orig?.color ? orig.color.clone() : new THREE.Color(LAYER_COLOR[baseFile(file)]);
        const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0 });
        m.material = mat;
        m.userData.meshId = id;
        return mat;
      });
      registry.set(id, { meshes, layer: ds.meshes.get(id)?.layer ?? (baseFile(file) as Layer), materials, base: materials.map((m) => m.color.clone()) });
    });
    return root;
  }, [gltf, file, ds, registry]);
  // A layer that loads late (vessels, ligaments, lymphatics) needs styling once its meshes are registered.
  useEffect(() => { useStore.setState((s) => ({ modelsLoaded: s.modelsLoaded + 1 })); }, [scene]);
  return <primitive object={scene} />;
}

/** How one mesh is drawn now: its layer's mode, overridden by hidden groups, hidden meshes and isolation. */
function meshMode(ds: Dataset, id: string, layer: Layer): LayerMode {
  const st = useStore.getState();
  const lm = st.layers[layer];
  if (lm === 'hidden') return 'hidden';
  if (st.hiddenMeshes.includes(id)) return 'hidden';
  const group = ds.meshes.get(id)?.group;
  if (group && st.hiddenGroups.includes(`${layer}/${group}`)) return 'hidden';
  if (st.isolated && !st.isolated.includes(id)) return 'ghost';
  return lm;
}

/** Applies layer modes and highlight colours to every registered mesh. */
function Styler({ ds, registry }: { ds: Dataset; registry: Registry }) {
  const { layers, selectedNode, selectedMesh, hoverMesh, mode, quiz, identify, hiddenGroups, hiddenMeshes, isolated, clipY, masteryMap, modelsLoaded, related } = useStore();
  const log = useStudy((s) => s.log);
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, -1, 0), 0), []);
  // Mastery map: each structure in its mastery colour, meshes outside the dataset dimmed. Never while being quizzed.
  const tint = useMemo(() => {
    if (!masteryMap || (mode !== 'explore' && mode !== 'progress')) return null;
    const m = masteryByNode(log);
    const colors = { strong: new THREE.Color(MASTERY_COLOR.strong), shaky: new THREE.Color(MASTERY_COLOR.shaky), weak: new THREE.Color(MASTERY_COLOR.weak), unseen: new THREE.Color(MASTERY_COLOR.unseen) };
    const dim = new THREE.Color('#3b4048');
    return (id: string) => { const node = ds.meshLinks.get(id)?.node; return node ? colors[(m.get(node)?.level ?? 'unseen') as Level] : dim; };
  }, [masteryMap, mode, log, ds]);
  useEffect(() => {
    const answerMeshes = new Set(quiz.revealed && quiz.target ? ds.meshesByNode.get(quiz.target) ?? [] : []);
    const wrongMesh = mode === 'quiz' && quiz.verdict?.kind === 'wrong' ? quiz.verdict.meshId : null;
    const selected = new Set(mode === 'explore' && selectedNode ? ds.meshesByNode.get(selectedNode) ?? [] : []);
    if (mode === 'explore' && selectedMesh) selected.add(selectedMesh);
    // Identify: the structure to name is highlighted like a selection.
    if (mode === 'identify' && identify.target) for (const id of ds.meshesByNode.get(identify.target) ?? []) selected.add(id);
    // Identify: answer structures asked to be shown on the model, in green.
    if (mode === 'identify') for (const n of related) for (const id of ds.meshesByNode.get(n) ?? []) answerMeshes.add(id);
    // A clicked piece of a split nerve stands out from the rest of its nerve.
    const piece = mode === 'explore' && selectedMesh && ds.meshes.get(selectedMesh)?.parent ? selectedMesh : null;
    const goodMesh = mode === 'quiz' && quiz.verdict && quiz.verdict.kind !== 'wrong' ? new Set(ds.meshesByNode.get(quiz.verdict.clicked.id)) : new Set<string>();
    for (const [id, e] of registry) {
      const lm = meshMode(ds, id, e.layer);
      let emissive: THREE.Color | null = null;
      let intensity = 0.55;
      if (answerMeshes.has(id) || goodMesh.has(id)) emissive = HL.answer;
      else if (id === wrongMesh) emissive = HL.wrong;
      else if (id === piece) { emissive = HL.piece; intensity = 0.8; }
      else if (selected.has(id)) emissive = HL.selected;
      else if (id === hoverMesh && lm === 'solid') { emissive = HL.hover; intensity = 0.4; }
      const forceShow = emissive && emissive !== HL.hover; // highlighted meshes show even on a ghost or hidden layer
      const visible = lm !== 'hidden' || !!forceShow;
      const ghost = lm === 'ghost' && !forceShow;
      // Highlighted structures are drawn "x-ray" style, on top of whatever covers them.
      const xray = !!forceShow;
      e.meshes.forEach((m) => { m.visible = visible; m.renderOrder = xray ? 10 : ghost ? 5 : 0; });
      const t = tint ? tint(id) : null;
      for (const [i, mat] of e.materials.entries()) {
        if (t) mat.color.copy(t); else if (e.base?.[i]) mat.color.copy(e.base[i]);
        mat.transparent = ghost || xray;
        mat.opacity = ghost ? 0.13 : xray ? 0.92 : 1;
        mat.depthWrite = !ghost && !xray;
        mat.depthTest = !xray;
        // Cut-away: clip everything above clipY, except highlighted structures.
        plane.constant = clipY ?? 0;
        mat.clippingPlanes = clipY != null && !xray ? [plane] : null;
        mat.clipShadows = false;
        mat.emissive.copy(emissive ?? new THREE.Color(0));
        mat.emissiveIntensity = emissive ? intensity : 0;
        mat.needsUpdate = true;
      }
    }
  }, [ds, registry, layers, selectedNode, selectedMesh, hoverMesh, mode, quiz, identify, hiddenGroups, hiddenMeshes, isolated, clipY, plane, tint, modelsLoaded, related]);
  return null;
}

/** Loads the rest of the body when the structure on show is stored there. */
function BodyLoader({ ds }: { ds: Dataset }) {
  const selectedNode = useStore((s) => s.selectedNode);
  const selectedMesh = useStore((s) => s.selectedMesh);
  const quizTarget = useStore((s) => s.quiz.target);
  const identifyTarget = useStore((s) => s.identify.target);
  const mode = useStore((s) => s.mode);
  const related = useStore((s) => s.related);
  useEffect(() => {
    const node = mode === 'quiz' ? quizTarget : mode === 'identify' ? identifyTarget : selectedNode;
    // A structure only the other body has (the uterus, while the male pelvis is shown): switch bodies.
    if (node && ds.otherSexNodes.has(node)) { useStore.getState().set({ sex: ds.sex === 'male' ? 'female' : 'male', wholeBody: true }); return; }
    if (useStore.getState().wholeBody) return;
    const ids = [...(node ? ds.meshesByNode.get(node) ?? [] : mode === 'explore' && selectedMesh ? [selectedMesh] : []),
      ...(mode === 'identify' ? related.flatMap((n) => ds.meshesByNode.get(n) ?? []) : [])];
    if (ids.some((id) => { const f = ds.meshes.get(id)?.file; return f && isBodyFile(f); })) useStore.getState().set({ wholeBody: true });
  }, [ds, mode, selectedNode, selectedMesh, quizTarget, identifyTarget, related]);
  return null;
}

/** Shows the whole body from the front. */
export function viewWholeBody() {
  window.dispatchEvent(new Event('ag-whole-body'));
}

/** Frames the camera on the current selection or quiz answer whenever focusToken changes. */
function Focus({ ds, registry, controls }: { ds: Dataset; registry: Registry; controls: React.RefObject<CameraControls | null> }) {
  const focusToken = useStore((s) => s.focusToken);
  useEffect(() => {
    if (!focusToken || !controls.current) return;
    const { mode, selectedNode, selectedMesh, quiz, identify, relatedFocus } = useStore.getState();
    // An answer structure picked in Identify ("show it on the model") takes the camera; else the question's target.
    const node = mode === 'quiz' ? quiz.target : mode === 'identify' ? identify.target : selectedNode;
    const ids = mode === 'identify' && relatedFocus.length ? relatedFocus.flatMap((n) => ds.meshesByNode.get(n) ?? [])
      : node ? ds.meshesByNode.get(node) ?? [] : mode === 'explore' && selectedMesh ? [selectedMesh] : [];
    // The structure's model file may still be loading (a layer just switched on): retry for a while.
    let tries = 0;
    let timer = 0;
    const frame = () => {
      const box = new THREE.Box3();
      for (const id of ids) for (const m of registry.get(id)?.meshes ?? []) box.expandByObject(m);
      if (box.isEmpty()) { if (tries++ < 160) timer = window.setTimeout(frame, 250); return; }
      fit(box);
    };
    const fit = (box: THREE.Box3) => {
    if (!controls.current) return;
    // Small structures: pad so there is some context around them.
    const size = box.getSize(new THREE.Vector3()).length();
    const pad = Math.max(0.03, size * 0.25);
    controls.current.fitToBox(box, true, { paddingTop: pad, paddingBottom: pad, paddingLeft: pad, paddingRight: pad });
    };
    frame();
    return () => window.clearTimeout(timer);
  }, [focusToken, ds, registry, controls]);
  return null;
}

/** A landmark pin: a small marker on the bone, registered like a mesh so it can be styled and picked. */
function PinMarker({ id, center, registry }: { id: string; center: Vec3; registry: Registry }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffb020', roughness: 0.4 }), []);
  useLayoutEffect(() => {
    const m = ref.current!;
    m.userData.meshId = id;
    registry.set(id, { meshes: [m], layer: 'landmarks', materials: [mat] });
    return () => { registry.delete(id); };
  }, [id, registry, mat]);
  return (
    <mesh ref={ref} position={center} material={mat}>
      <sphereGeometry args={[PIN_RADIUS, 16, 12]} />
    </mesh>
  );
}

export type PlaceHandler = (meshId: string, point: Vec3, normal: Vec3 | undefined) => void;

export function Viewer({ ds, onPick, onPlace }: { ds: Dataset; onPick: (meshId: string, alt: boolean) => void; onPlace: PlaceHandler }) {
  const registry = useMemo<Registry>(() => new Map(), []);
  const controls = useRef<CameraControls | null>(null);
  const layers = useStore((s) => s.layers);
  const wholeBody = useStore((s) => s.wholeBody);
  const sex = useStore((s) => s.sex);
  const set = useStore((s) => s.set);
  const hoverRef = useRef<string | null>(null);

  const pickable = (o: THREE.Object3D) => {
    const id = o.userData.meshId as string | undefined;
    if (!id || !o.visible) return null;
    const e = registry.get(id);
    return e && meshMode(ds, id, e.layer) === 'solid' ? id : null;
  };
  const firstPick = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const clipY = useStore.getState().clipY;
    for (const hit of e.intersections) {
      if (clipY != null && hit.point.y > clipY) continue; // that part is cut away
      const id = pickable(hit.object); if (id) return id;
    }
    return null;
  };

  return (
    <Canvas camera={{ position: [0.32, 1.6, 0.55], fov: 35, near: 0.005, far: 20 }} dpr={[1, 2]} gl={{ localClippingEnabled: true }}
      onPointerMissed={() => { if (useStore.getState().mode === 'explore') useStore.getState().select(null); }}>
      <color attach="background" args={['#14171c']} />
      <hemisphereLight args={['#ffffff', '#3a3a44', 1.4]} />
      <directionalLight position={[1, 3, 2]} intensity={1.6} />
      <directionalLight position={[-2, 1, -1]} intensity={0.6} />
      <CameraControls ref={controls} makeDefault minDistance={0.03} maxDistance={2.5} />
      <SetTarget controls={controls} registry={registry} />
      <group
        onPointerMove={(e) => {
          e.stopPropagation();
          const id = firstPick(e);
          if (id !== hoverRef.current) { hoverRef.current = id; set({ hoverMesh: id }); }
        }}
        onPointerOut={() => { hoverRef.current = null; set({ hoverMesh: null }); }}
        onClick={(e) => {
          e.stopPropagation();
          if (e.delta > 4) return; // it was a drag to rotate, not a click
          if (useStore.getState().placing) {
            // Placing a landmark pin: the first visible bone under the cursor, even a ghosted one.
            const clipY = useStore.getState().clipY;
            for (const hit of e.intersections) {
              if (clipY != null && hit.point.y > clipY) continue;
              const id = hit.object.userData.meshId as string | undefined;
              if (!id || !hit.object.visible || registry.get(id)?.layer !== 'bones') continue;
              const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : null;
              const r = (v: number) => Math.round(v * 10000) / 10000;
              onPlace(id, [r(hit.point.x), r(hit.point.y), r(hit.point.z)], n ? [r(n.x), r(n.y), r(n.z)] : undefined);
              return;
            }
            return;
          }
          const id = firstPick(e);
          if (id) onPick(id, e.altKey || e.shiftKey);
        }}>
        {[...ds.meshes.values()].filter((m) => isPin(m.id)).map((m) => (
          <PinMarker key={m.id} id={m.id} registry={registry}
            center={[(m.min[0] + m.max[0]) / 2, (m.min[1] + m.max[1]) / 2, (m.min[2] + m.max[2]) / 2]} />
        ))}
        {FILES.map((f) => (!isBodyFile(f) || wholeBody) && (!isFemaleFile(f) || sex === 'female') && (ALWAYS_LOAD.includes(baseFile(f)) || layers[baseFile(f) as Layer] !== 'hidden') && (
          <Suspense key={f} fallback={null}><FileModel file={f} ds={ds} registry={registry} /></Suspense>
        ))}
      </group>
      <Styler ds={ds} registry={registry} />
      <Focus ds={ds} registry={registry} controls={controls} />
      <BodyLoader ds={ds} />
    </Canvas>
  );
}

/** Starts the camera looking at the head and neck. */
function SetTarget({ controls, registry }: { controls: React.RefObject<CameraControls | null>; registry: Registry }) {
  useEffect(() => {
    controls.current?.setLookAt(0.32, 1.6, 0.55, 0, 1.55, 0, false);
    const reset = () => controls.current?.setLookAt(0.32, 1.6, 0.55, 0, 1.55, 0, true);
    // Preset views: look at the focus meshes from a direction.
    const view = (e: Event) => {
      const { ids, dir, zoom } = (e as CustomEvent<{ ids: string[]; dir: [number, number, number]; zoom: number }>).detail;
      const box = new THREE.Box3();
      for (const id of ids) for (const m of registry.get(id)?.meshes ?? []) box.expandByObject(m);
      if (box.isEmpty() || !controls.current) return;
      const c = box.getCenter(new THREE.Vector3());
      const r = Math.max(0.03, box.getSize(new THREE.Vector3()).length() / 2);
      const p = new THREE.Vector3(...dir).normalize().multiplyScalar(r * 3.2 * zoom).add(c);
      controls.current.setLookAt(p.x, p.y, p.z, c.x, c.y, c.z, true);
    };
    const body = () => controls.current?.setLookAt(0.9, 1.1, 2.6, 0, 0.95, 0, true);
    window.addEventListener('ag-whole-body', body);
    window.addEventListener('ag-reset-camera', reset);
    window.addEventListener('ag-view', view);
    return () => { window.removeEventListener('ag-whole-body', body); window.removeEventListener('ag-reset-camera', reset); window.removeEventListener('ag-view', view); };
  }, [controls, registry]);
  return null;
}

export function resetCamera() {
  window.dispatchEvent(new Event('ag-reset-camera'));
}

import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { CameraControls, useGLTF } from '@react-three/drei';
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { PIN_RADIUS, isPin, type Vec3 } from './pins';
import * as THREE from 'three';
import { FILES, baseFile, isBodyFile, isFemaleFile, type BaseFile, type Dataset, type Layer, type ModelFile } from './data';
import { useStore } from './store';
import { exitContext, walkContext } from './context';
import { meshMode, showSolid, sliceQuizActive } from './meshMode';
import { isCutAway, planeOf } from './slice';
import { SliceCaps, SliceFrame, aimThrough, capsBox, faceCut, type Caps } from './SliceScene';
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

/** Applies layer modes and highlight colours to every registered mesh. */
function Styler({ ds, registry, caps }: { ds: Dataset; registry: Registry; caps: Caps }) {
  const { layers, selectedNode, selectedMesh, hoverMesh, mode, quiz, identify, hiddenGroups, hiddenMeshes, isolated, slice, sliceQuiz, sliceBehind, capsVersion, masteryMap, modelsLoaded, related, context, wrongFlash } = useStore();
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
    // Show in context: the structure in blue and what it links to in green, whatever the mode.
    const ctx = !!context;
    const answerMeshes = new Set(!ctx && quiz.revealed && quiz.target ? ds.meshesByNode.get(quiz.target) ?? [] : []);
    const wrongMesh = !ctx && mode === 'quiz' ? wrongFlash : null;
    const selected = new Set(ctx ? context.self : mode === 'explore' && selectedNode ? ds.meshesByNode.get(selectedNode) ?? [] : []);
    if (!ctx && mode === 'explore' && selectedMesh) selected.add(selectedMesh);
    // Identify: the structure to name is highlighted like a selection.
    if (!ctx && mode === 'identify' && identify.target) for (const id of ds.meshesByNode.get(identify.target) ?? []) selected.add(id);
    // Identify: answer structures asked to be shown on the model, in green.
    for (const n of related) for (const id of ds.meshesByNode.get(n) ?? []) answerMeshes.add(id);
    // A clicked piece of a split nerve stands out from the rest of its nerve.
    const piece = !ctx && mode === 'explore' && selectedMesh && ds.meshes.get(selectedMesh)?.parent ? selectedMesh : null;
    const goodMesh = !ctx && mode === 'quiz' && quiz.verdict && quiz.verdict.kind !== 'wrong' ? new Set(ds.meshesByNode.get(quiz.verdict.clicked.id)) : new Set<string>();
    // On a cut face, highlights stay on the cut: nothing is drawn through it, which would give the answer away.
    const onCut = !!slice && sliceQuizActive();
    if (slice) { const p = planeOf(slice); plane.normal.set(...p.normal); plane.constant = p.constant; }
    for (const [id, e] of registry) {
      const lm = meshMode(ds, id, e.layer);
      let emissive: THREE.Color | null = null;
      let intensity = 0.55;
      if (answerMeshes.has(id) || goodMesh.has(id)) emissive = HL.answer;
      else if (id === wrongMesh) emissive = HL.wrong;
      else if (id === piece) { emissive = HL.piece; intensity = 0.8; }
      else if (selected.has(id)) emissive = HL.selected;
      else if (id === hoverMesh && lm === 'solid') { emissive = HL.hover; intensity = 0.4; }
      // Highlighted meshes show even on a ghost or hidden layer, drawn over what covers them; a wrong click
      // is only tinted where it is, so it never hides the structure being looked for.
      const forceShow = emissive && emissive !== HL.hover && emissive !== HL.wrong;
      const visible = lm !== 'hidden' || !!forceShow;
      const ghost = lm === 'ghost' && !forceShow;
      // Highlighted structures are drawn "x-ray" style, on top of whatever covers them.
      const xray = !!forceShow && !onCut;
      // Behind the cut: the model can be grayed or hidden, so the cut face stands out (except a structure drawn through the cut).
      const behind = slice && !xray ? sliceBehind : 'full';
      e.meshes.forEach((m) => { m.visible = visible && (behind !== 'hidden' || xray); m.renderOrder = xray ? 10 : ghost ? 5 : 0; });
      const t = tint ? tint(id) : null;
      for (const [i, mat] of e.materials.entries()) {
        if (t) mat.color.copy(t); else if (e.base?.[i]) mat.color.copy(e.base[i]);
        // A highlight tints the surface too, not just its glow, so pale structures (nerves) clearly take the colour.
        // Nerves are thin and nearly white, so they take more of it.
        if (emissive && emissive !== HL.hover) mat.color.lerp(emissive, e.layer === 'nerves' ? 0.8 : 0.5);
        if (behind === 'gray') { const l = 0.25 + 0.35 * (mat.color.r * 0.3 + mat.color.g * 0.59 + mat.color.b * 0.11); mat.color.setRGB(l, l, l); }
        mat.transparent = ghost || xray;
        mat.opacity = ghost ? 0.13 : xray ? 0.92 : 1;
        mat.depthWrite = !ghost && !xray;
        mat.depthTest = !xray;
        // Slice: clip everything on the cut-away side, except structures highlighted through it.
        mat.clippingPlanes = slice && !xray ? [plane] : null;
        mat.clipShadows = false;
        mat.emissive.copy(emissive ?? new THREE.Color(0));
        mat.emissiveIntensity = emissive ? (e.layer === 'nerves' && emissive !== HL.hover ? Math.max(intensity, 0.8) : intensity) : 0;
        mat.needsUpdate = true;
      }
      // The structure's cut face: its layer colour, tinted by any highlight; hidden while the whole structure is drawn through the cut.
      const cap = caps.get(id);
      if (cap) {
        const show = visible && !xray && !ghost;
        for (const m of cap.meshes) m.visible = show;
        for (const l of cap.lines) l.visible = show;
        const c = t ? t.clone() : cap.base.clone();
        if (emissive === HL.hover) c.lerp(new THREE.Color('#ffffff'), 0.3);
        else if (emissive) c.lerp(emissive, 0.7);
        cap.mat.color.copy(c);
      }
    }
  }, [ds, registry, caps, layers, selectedNode, selectedMesh, hoverMesh, mode, quiz, identify, hiddenGroups, hiddenMeshes, isolated, slice, sliceQuiz, sliceBehind, capsVersion, plane, tint, modelsLoaded, related, context, wrongFlash]);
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
      ...related.flatMap((n) => ds.meshesByNode.get(n) ?? [])];
    if (ids.some((id) => { const f = ds.meshes.get(id)?.file; return f && isBodyFile(f); })) useStore.getState().set({ wholeBody: true });
  }, [ds, mode, selectedNode, selectedMesh, quizTarget, identifyTarget, related]);
  return null;
}

/** Shows the whole body from the front. */
export function viewWholeBody() {
  window.dispatchEvent(new Event('ag-whole-body'));
}

/** Frames the camera on the current selection or quiz answer whenever focusToken changes. */
function Focus({ ds, registry, caps, controls }: { ds: Dataset; registry: Registry; caps: Caps; controls: React.RefObject<CameraControls | null> }) {
  const focusToken = useStore((s) => s.focusToken);
  useEffect(() => {
    if (!focusToken || !controls.current) return;
    const { mode, selectedNode, selectedMesh, quiz, identify, relatedFocus } = useStore.getState();
    // An answer structure picked in Identify ("show it on the model") takes the camera; else the question's target.
    const node = mode === 'quiz' ? quiz.target : mode === 'identify' ? identify.target : selectedNode;
    const ids = relatedFocus.length ? relatedFocus.flatMap((n) => ds.meshesByNode.get(n) ?? [])
      : node ? ds.meshesByNode.get(node) ?? [] : mode === 'explore' && selectedMesh ? [selectedMesh] : [];
    // On a cut face, "zoom to it" frames the structure's cut face, seen straight on; a new question aims the plane instead (SliceAim).
    const slice = useStore.getState().slice;
    if (slice && sliceQuizActive()) {
      const box = capsBox(caps, ids);
      if (!box.isEmpty()) faceCut(controls.current, slice, box.getCenter(new THREE.Vector3()), Math.max(0.07, box.getSize(new THREE.Vector3()).length() * 4));
      return;
    }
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

export function Viewer({ ds, onPick, onPlace }: { ds: Dataset; onPick: (meshId: string, alt: boolean, cap: boolean) => void; onPlace: PlaceHandler }) {
  const registry = useMemo<Registry>(() => new Map(), []);
  const caps = useMemo<Caps>(() => new Map(), []);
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
  const firstPick = (e: ThreeEvent<PointerEvent | MouseEvent>): { id: string; cap: boolean } | null => {
    const slice = useStore.getState().slice;
    for (const hit of e.intersections) {
      const cap = !!hit.object.userData.cap;
      if (slice && !cap && isCutAway(slice, hit.point)) continue; // that part is cut away
      const id = pickable(hit.object); if (id) return { id, cap };
    }
    return null;
  };

  return (
    <Canvas camera={{ position: [0.32, 1.6, 0.55], fov: 35, near: 0.005, far: 20 }} dpr={[1, 2]} gl={{ localClippingEnabled: true }}
      onPointerMissed={() => {
        // A click on empty space leaves the context view, and in Explore clears the selection.
        exitContext();
        useStore.getState().set({ wrongFlash: null });
        if (useStore.getState().mode === 'explore') useStore.getState().select(null);
      }}>
      <color attach="background" args={['#14171c']} />
      <DepthFade />
      <hemisphereLight args={['#ffffff', '#3a3a44', 1.4]} />
      <directionalLight position={[1, 3, 2]} intensity={1.6} />
      <directionalLight position={[-2, 1, -1]} intensity={0.6} />
      <CameraControls ref={controls} makeDefault minDistance={0.03} maxDistance={2.5} />
      <SetTarget controls={controls} registry={registry} />
      <group
        onPointerMove={(e) => {
          e.stopPropagation();
          const id = firstPick(e)?.id ?? null;
          if (id !== hoverRef.current) { hoverRef.current = id; set({ hoverMesh: id }); }
        }}
        onPointerOut={() => { hoverRef.current = null; set({ hoverMesh: null }); }}
        onClick={(e) => {
          e.stopPropagation();
          if (e.delta > 4) return; // it was a drag to rotate, not a click
          if (useStore.getState().placing) {
            // Placing a landmark pin: the first visible bone under the cursor, even a ghosted one.
            const slice = useStore.getState().slice;
            for (const hit of e.intersections) {
              if (hit.object.userData.cap || (slice && isCutAway(slice, hit.point))) continue;
              const id = hit.object.userData.meshId as string | undefined;
              if (!id || !hit.object.visible || registry.get(id)?.layer !== 'bones') continue;
              const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : null;
              const r = (v: number) => Math.round(v * 10000) / 10000;
              onPlace(id, [r(hit.point.x), r(hit.point.y), r(hit.point.z)], n ? [r(n.x), r(n.y), r(n.z)] : undefined);
              return;
            }
            return;
          }
          const hit = firstPick(e);
          if (hit) onPick(hit.id, e.altKey || e.shiftKey, hit.cap);
        }}>
        {[...ds.meshes.values()].filter((m) => isPin(m.id)).map((m) => (
          <PinMarker key={m.id} id={m.id} registry={registry}
            center={[(m.min[0] + m.max[0]) / 2, (m.min[1] + m.max[1]) / 2, (m.min[2] + m.max[2]) / 2]} />
        ))}
        <SliceCaps ds={ds} registry={registry} caps={caps} />
        {FILES.map((f) => (!isBodyFile(f) || wholeBody) && (!isFemaleFile(f) || sex === 'female') && (ALWAYS_LOAD.includes(baseFile(f)) || layers[baseFile(f) as Layer] !== 'hidden') && (
          <Suspense key={f} fallback={null}><FileModel file={f} ds={ds} registry={registry} /></Suspense>
        ))}
      </group>
      <SliceFrame ds={ds} controls={controls} />
      <Styler ds={ds} registry={registry} caps={caps} />
      <Focus ds={ds} registry={registry} caps={caps} controls={controls} />
      <SliceAim ds={ds} registry={registry} caps={caps} controls={controls} />
      <BodyLoader ds={ds} />
      <ContextLayout ds={ds} />
    </Canvas>
  );
}

/** Starts the camera looking at the head and neck. */
function SetTarget({ controls, registry }: { controls: React.RefObject<CameraControls | null>; registry: Registry }) {
  useEffect(() => {
    controls.current?.setLookAt(0.32, 1.6, 0.55, 0, 1.55, 0, false);
    // After an animated move, drop whole extra turns so the camera takes the short way round (normalizeRotations).
    const reset = () => { controls.current?.setLookAt(0.32, 1.6, 0.55, 0, 1.55, 0, true); controls.current?.normalizeRotations(); };
    // Preset views: look at the focus meshes from a direction.
    const view = (e: Event) => {
      const { ids, dir, zoom, box: known } = (e as CustomEvent<{ ids: string[]; dir: [number, number, number]; zoom: number; box?: { min: number[]; max: number[] } | null }>).detail;
      const box = new THREE.Box3();
      for (const id of ids) for (const m of registry.get(id)?.meshes ?? []) box.expandByObject(m);
      // Not loaded yet: frame the box the mesh list gives.
      if (box.isEmpty() && known) box.set(new THREE.Vector3(...known.min), new THREE.Vector3(...known.max));
      if (box.isEmpty() || !controls.current) return;
      const c = box.getCenter(new THREE.Vector3());
      const r = Math.max(0.03, box.getSize(new THREE.Vector3()).length() / 2);
      const p = new THREE.Vector3(...dir).normalize().multiplyScalar(r * 3.2 * zoom).add(c);
      controls.current.setLookAt(p.x, p.y, p.z, c.x, c.y, c.z, true);
      controls.current.normalizeRotations();
    };
    const body = () => { controls.current?.setLookAt(0.9, 1.1, 2.6, 0, 0.95, 0, true); controls.current?.normalizeRotations(); };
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

/**
 * Moves the plane through the quiz structure when a new cut-face question starts (aimToken),
 * and faces the cut on request ("ag-face-cut").
 */
function SliceAim({ ds, registry, caps, controls }: { ds: Dataset; registry: Registry; caps: Caps; controls: React.RefObject<CameraControls | null> }) {
  const aimToken = useStore((s) => s.aimToken);
  const mode = useStore((s) => s.mode);
  useEffect(() => {
    if (!aimToken) return;
    const { mode, quiz, identify, sliceQuiz } = useStore.getState();
    const node = mode === 'quiz' ? quiz.target : mode === 'identify' ? identify.target : null;
    if (!node || !sliceQuiz.on) return;
    const ids = (ds.meshesByNode.get(node) ?? []).filter((id) => !isPin(id));
    showSolid(ds, ids); // only solid layers get cut faces
    let tries = 0;
    let timer = 0;
    const go = () => {
      const meshes = ids.map((id) => registry.get(id)?.meshes ?? []).filter((m) => m.length);
      // The structure's model file may still be loading: wait for it.
      if (meshes.length < ids.length && tries++ < 160) { timer = window.setTimeout(go, 250); return; }
      const aim = aimThrough(meshes, sliceQuiz.axis, Math.random);
      if (!aim) { useStore.getState().set({ sliceMiss: node }); return; }
      useStore.getState().set({ slice: aim.slice, sliceMiss: null });
      if (!controls.current) return;
      // Identify: frame the structure with some context. Find: a wider view, not centred on the answer.
      const size = mode === 'identify' ? Math.max(0.1, aim.size * 4) : Math.max(0.16, aim.size * 6);
      const c = aim.center.clone();
      if (mode === 'quiz') {
        const jitter = new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(size * 0.5);
        jitter.setComponent(['sagittal', 'axial', 'coronal'].indexOf(aim.slice.axis), 0);
        c.add(jitter);
      }
      faceCut(controls.current, aim.slice, c, size);
    };
    go();
    return () => window.clearTimeout(timer);
  }, [aimToken, mode, ds, registry, controls]);
  useEffect(() => {
    const face = () => {
      const slice = useStore.getState().slice;
      if (!slice || !controls.current) return;
      const box = capsBox(caps);
      if (box.isEmpty()) return;
      const size = box.getSize(new THREE.Vector3());
      faceCut(controls.current, slice, box.getCenter(new THREE.Vector3()), Math.max(size.x, size.y, size.z) * 1.15);
    };
    window.addEventListener('ag-face-cut', face);
    return () => window.removeEventListener('ag-face-cut', face);
  }, [caps, controls]);
  return null;
}

/** Turns the camera to look straight at the cut face. */
export function faceTheCut() {
  window.dispatchEvent(new Event('ag-face-cut'));
}

const BG = '#14171c';
/**
 * "Fade with depth": fog that starts at the cut face and reaches the background colour sliceFade behind it,
 * measured from the camera along its view, so it is exact when facing the cut. The fog is always there,
 * pushed out of reach when not fading, so materials never need rebuilding.
 */
function DepthFade() {
  const scene = useThree((s) => s.scene);
  useEffect(() => { scene.fog = new THREE.Fog(BG, 1e6, 1e6 + 1); return () => { scene.fog = null; }; }, [scene]);
  useFrame(({ camera }) => {
    const fog = scene.fog as THREE.Fog | null;
    if (!fog) return;
    const { slice, sliceBehind, sliceFade } = useStore.getState();
    if (!slice || sliceBehind !== 'fade') { fog.near = 1e6; fog.far = 1e6 + 1; return; }
    const p = planeOf(slice);
    const d = Math.abs(p.normal[0] * camera.position.x + p.normal[1] * camera.position.y + p.normal[2] * camera.position.z + p.constant);
    fog.near = d;
    fog.far = d + sliceFade;
  });
  return null;
}

interface CtxLabel { key: string; pos: [number, number, number]; names: string[]; rels: string[]; go: string; on: string | null }

/** Show in context: one label per place on the model, naming what is there and its link. */
function useContextLabels(ds: Dataset): CtxLabel[] {
  const context = useStore((s) => s.context);
  const wholeBody = useStore((s) => s.wholeBody);
  return useMemo(() => {
    if (!context) return [];
    // A feature shown as the whole it is part of (a foramen as its bone) is named on that whole.
    const byAt = new Map<string, CtxLabel>();
    for (const i of context.items) {
      if (!i.at) continue;
      const l = byAt.get(i.at) ?? { key: i.at, pos: [0, 0, 0], names: [], rels: [], go: i.id, on: null };
      const name = ds.nodes.get(i.id)?.name ?? i.id;
      if (!l.names.includes(name)) l.names.push(name);
      if (!l.rels.includes(i.rel)) l.rels.push(i.rel);
      if (i.at !== i.id && !context.items.some((x) => x.id === i.at)) l.on = ds.nodes.get(i.at)?.name ?? null;
      byAt.set(i.at, l);
    }
    const out: CtxLabel[] = [];
    for (const [at, l] of byAt) {
      const ids = ds.meshesByNode.get(at) ?? [];
      // Bilateral structures are labelled once, on the left.
      const side = ids.filter((id) => /\.l$/i.test(id));
      const use = (side.length ? side : ids).map((id) => ds.meshes.get(id)).filter((m) => !!m && (wholeBody || !isBodyFile(m.file)));
      if (!use.length) continue;
      const min = [0, 1, 2].map((k) => Math.min(...use.map((m) => m!.min[k])));
      const max = [0, 1, 2].map((k) => Math.max(...use.map((m) => m!.max[k])));
      out.push({ ...l, pos: [0, 1, 2].map((k) => (min[k] + max[k]) / 2) as [number, number, number] });
      if (out.length >= 40) break;
    }
    return out;
  }, [context, ds, wholeBody]);
}

// The label elements, drawn over the canvas by ContextOverlay and placed each frame by ContextLayout.
const labelEls = { boxes: [] as (HTMLButtonElement | null)[], lines: [] as (SVGLineElement | null)[], dots: [] as (SVGCircleElement | null)[] };

/** Places the context labels on screen every frame: each starts on its structure and moves down past any label already there, with a line back. */
function ContextLayout({ ds }: { ds: Dataset }) {
  const labels = useContextLabels(ds);
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    if (!labels.length) return;
    const pts = labels.map((l, i) => {
      v.set(...l.pos).project(camera);
      return { i, x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height, off: v.z > 1 };
    }).sort((a, b) => a.y - b.y);
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    for (const p of pts) {
      const el = labelEls.boxes[p.i];
      const ln = labelEls.lines[p.i];
      const dot = labelEls.dots[p.i];
      if (!el || !ln || !dot) continue;
      const vis = p.off ? 'hidden' : 'visible';
      el.style.visibility = ln.style.visibility = dot.style.visibility = vis;
      if (p.off) continue;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const x = Math.max(2, Math.min(size.width - w - 2, p.x - w / 2));
      let y = p.y - h / 2;
      for (let n = 0; n < 60; n++) {
        const hit = placed.find((q) => x < q.x + q.w + 2 && q.x < x + w + 2 && y < q.y + q.h + 2 && q.y < y + h + 2);
        if (!hit) break;
        y = hit.y + hit.h + 3;
      }
      placed.push({ x, y, w, h });
      el.style.transform = `translate(${x}px, ${y}px)`;
      ln.setAttribute('x1', String(p.x)); ln.setAttribute('y1', String(p.y));
      ln.setAttribute('x2', String(x + w / 2)); ln.setAttribute('y2', String(y + h / 2));
      dot.setAttribute('cx', String(p.x)); dot.setAttribute('cy', String(p.y));
    }
  });
  return null;
}

/** Show in context: each linked structure labelled on the model with its link. Click a label to see that structure's context. */
export function ContextOverlay({ ds }: { ds: Dataset }) {
  const labels = useContextLabels(ds);
  if (!labels.length) return null;
  return (
    <div className="ctxlabels">
      <svg>
        {labels.map((l, i) => <line key={l.key} ref={(e) => { labelEls.lines[i] = e; }} style={{ visibility: 'hidden' }} />)}
        {labels.map((l, i) => <circle key={l.key} r={2.5} ref={(e) => { labelEls.dots[i] = e; }} style={{ visibility: 'hidden' }} />)}
      </svg>
      {labels.map((l, i) => (
        <button key={l.key} ref={(e) => { labelEls.boxes[i] = e; }} className="ctxlabel" style={{ visibility: 'hidden' }} onClick={() => walkContext(ds, l.go)} title="Show this structure in context">
          <span className="rel">{l.rels.join(' · ')}</span>{l.names.slice(0, 3).join(', ')}{l.names.length > 3 ? ` +${l.names.length - 3}` : ''}
          {l.on && <span className="on">on the {l.on.toLowerCase()}</span>}
        </button>
      ))}
    </div>
  );
}

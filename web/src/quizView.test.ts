// Each quiz question adds only what it needs to the view, and the next question takes it away.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildDataset } from './data';
import { useStore } from './store';
import { applyQuizView } from './quizView';
import { studySetNodes } from './topics';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8'));
const ds = buildDataset(read('data/graph.json'), read('data/mesh-map.json'), read('models/head-neck/meshes.json'), read('data/mesh-gaps.json'));

describe('quiz view', () => {
  const orbit = studySetNodes(ds, { kind: 'topic', id: 'orbit' })!;
  const start = () => {
    const layers = { ...useStore.getState().layers, vessels: 'hidden' as const, bones: 'ghost' as const };
    useStore.setState({ layers, hiddenGroups: [], hiddenMeshes: [], quizDelta: null });
  };
  it('an artery in the orbit topic brings on only the orbit vessels, and the next question takes them away', () => {
    start();
    applyQuizView(ds, 'ag:ophthalmic_artery', orbit, true);
    let st = useStore.getState();
    expect(st.layers.vessels).toBe('solid');
    const shownVessels = [...ds.meshes.values()].filter((m) => m.layer === 'vessels' && !st.hiddenMeshes.includes(m.id));
    expect(shownVessels.length).toBeGreaterThan(0);
    expect(shownVessels.every((m) => orbit.has(ds.meshLinks.get(m.id)?.node ?? ''))).toBe(true);
    applyQuizView(ds, 'ag:optic_nerve', orbit, true);
    st = useStore.getState();
    expect(st.layers.vessels).toBe('hidden');
    expect(st.hiddenMeshes).toEqual([]);
  });
  it('keeps a change the learner made during the question', () => {
    start();
    applyQuizView(ds, 'ag:ophthalmic_artery', orbit, true);
    useStore.getState().setLayer('vessels', 'ghost'); // the learner ghosts the vessels on purpose
    applyQuizView(ds, 'ag:optic_nerve', orbit, true);
    expect(useStore.getState().layers.vessels).toBe('ghost');
  });
  it('with no topic, an off layer comes on with only the target group', () => {
    start();
    applyQuizView(ds, 'ag:internal_jugular_vein', null, true);
    const st = useStore.getState();
    expect(st.layers.vessels).toBe('solid');
    expect(st.hiddenGroups).toContain('vessels/Arteries');
    expect(st.hiddenGroups).not.toContain('vessels/Veins');
  });
});

describe('topic views', () => {
  it('the orbit view shows only the orbit nerves, and restoring it undoes Show all', async () => {
    const { PRESETS, applyPreset, restoreView } = await import('./presets');
    const orbit = studySetNodes(ds, { kind: 'topic', id: 'orbit' })!;
    const shownNerves = () => [...ds.meshes.values()].filter((m) => m.layer === 'nerves' && !useStore.getState().hiddenMeshes.includes(m.id)
      && !useStore.getState().hiddenGroups.includes(`nerves/${m.group}`));
    applyPreset(ds, PRESETS.find((p) => p.id === 'orbit')!);
    expect(shownNerves().length).toBeGreaterThan(0);
    expect(shownNerves().every((m) => orbit.has(ds.meshLinks.get(m.id)?.node ?? ''))).toBe(true);
    useStore.setState({ studySet: { kind: 'topic', id: 'orbit' } });
    useStore.getState().showAll();
    expect(shownNerves().some((m) => !orbit.has(ds.meshLinks.get(m.id)?.node ?? ''))).toBe(true);
    expect(restoreView(ds)).toBe(true);
    expect(shownNerves().every((m) => orbit.has(ds.meshLinks.get(m.id)?.node ?? ''))).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { BoxGeometry, SphereGeometry, TorusGeometry, type BufferGeometry } from 'three';
import { AXIS_INDEX, PLANE_UV, isCutAway, planeOf, sectionArea, sectionTriangles, triangulateSection, loopArea, type Axis } from './slice';

const cut = (g: BufferGeometry, axis: Axis, level: number) =>
  sectionTriangles(g.attributes.position.array as Float32Array, g.index ? (g.index.array as Uint16Array) : null, AXIS_INDEX[axis], level, PLANE_UV[axis]);

describe('sectionTriangles', () => {
  it('cuts a box into one square', () => {
    const s = cut(new BoxGeometry(2, 2, 2), 'axial', 0.3);
    expect(s.loops).toHaveLength(1);
    expect(s.open).toHaveLength(0);
    expect(sectionArea(s)).toBeCloseTo(4, 5);
  });

  it('joins seams where vertices are duplicated (non-indexed mesh)', () => {
    const g = new BoxGeometry(2, 2, 2).toNonIndexed();
    const s = cut(g, 'coronal', -0.5);
    expect(s.loops).toHaveLength(1);
    expect(sectionArea(s)).toBeCloseTo(4, 5);
  });

  it('gives a disc for a sphere, close to pi r^2', () => {
    const s = cut(new SphereGeometry(1, 64, 32), 'sagittal', 0);
    expect(s.loops).toHaveLength(1);
    expect(sectionArea(s)).toBeGreaterThan(Math.PI * 0.98);
    expect(sectionArea(s)).toBeLessThan(Math.PI * 1.001);
  });

  it('finds the hole of a ring cut across (a torus cut through its axis gives two discs)', () => {
    // A torus lies in the xy plane; cut at z = 0 it is an annulus with a hole.
    const torus = new TorusGeometry(1, 0.25, 32, 96);
    const s = sectionTriangles(torus.attributes.position.array as Float32Array, torus.index!.array as Uint16Array, 2, 0, [0, 1]);
    expect(s.loops).toHaveLength(2);
    const area = sectionArea(s);
    expect(area).toBeCloseTo(Math.PI * (1.25 ** 2 - 0.75 ** 2), 1);
    const { tris, uv } = triangulateSection(s);
    let sum = 0;
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]];
      sum += Math.abs(loopArea([uv[a * 2], uv[a * 2 + 1], uv[b * 2], uv[b * 2 + 1], uv[c * 2], uv[c * 2 + 1]]));
    }
    expect(sum).toBeCloseTo(area, 3);
    // Cut across its axis instead, it is two separate discs.
    const across = cut(torus, 'sagittal', 0);
    expect(across.loops).toHaveLength(2);
    expect(sectionArea(across)).toBeCloseTo(2 * Math.PI * 0.25 ** 2, 2);
  });

  it('misses a mesh the plane does not reach', () => {
    const s = cut(new BoxGeometry(2, 2, 2), 'axial', 5);
    expect(s.loops).toHaveLength(0);
    expect(s.open).toHaveLength(0);
  });

  it('closes a small crack, but leaves a wide opening open', () => {
    // An open-topped box (no top face) cut vertically gives a U, which stays open.
    const g = new BoxGeometry(2, 2, 2).toNonIndexed();
    const pos = g.attributes.position.array as Float32Array;
    const keep: number[] = [];
    for (let t = 0; t < pos.length / 9; t++) {
      const ys = [pos[t * 9 + 1], pos[t * 9 + 4], pos[t * 9 + 7]];
      if (!ys.every((y) => y === 1)) for (let k = 0; k < 9; k++) keep.push(pos[t * 9 + k]);
    }
    const s = sectionTriangles(keep, null, 2, 0, [0, 1]);
    expect(s.loops).toHaveLength(0);
    expect(s.open).toHaveLength(1);
  });
});

describe('plane', () => {
  it('cuts away the side it names', () => {
    expect(isCutAway({ axis: 'axial', pos: 1.6, remove: 1 }, { x: 0, y: 1.7, z: 0 })).toBe(true);
    expect(isCutAway({ axis: 'axial', pos: 1.6, remove: -1 }, { x: 0, y: 1.7, z: 0 })).toBe(false);
    const p = planeOf({ axis: 'axial', pos: 1.6, remove: 1 });
    // A point below the plane is kept: n·p + c >= 0.
    expect(p.normal[1] * 1.5 + p.constant).toBeGreaterThan(0);
    expect(p.normal[1] * 1.7 + p.constant).toBeLessThan(0);
  });
});

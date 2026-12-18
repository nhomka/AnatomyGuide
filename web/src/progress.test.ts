import { describe, expect, it } from 'vitest';
import { lastDays, masteryByNode, mergeAnswers, mergeSeconds, missedSince, parseProgressFile, streak, topicStats, weakest, type Answer } from './progress';

const a = (node: string, score: number, t: number, kind: Answer['kind'] = 'find'): Answer => ({ node, score, t, kind });

describe('mastery', () => {
  it('averages the last three answers about a structure', () => {
    const m = masteryByNode([a('x', 0, 1), a('x', 1, 2), a('x', 1, 3), a('x', 1, 4), a('y', 0.5, 5), a('z', 0, 6)]);
    expect(m.get('x')).toMatchObject({ level: 'strong', avg: 1, n: 4 });
    expect(m.get('y')!.level).toBe('shaky');
    expect(m.get('z')!.level).toBe('weak');
  });
  it('counts topic coverage and lists the weakest first', () => {
    const m = masteryByNode([a('x', 1, 1), a('y', 0.6, 2), a('z', 0, 3), a('w', 0.2, 4)]);
    expect(topicStats(['x', 'y', 'z', 'unseen'], m)).toMatchObject({ total: 4, seen: 3, strong: 1, shaky: 1, weak: 1 });
    expect(weakest(['x', 'y', 'z', 'w', 'unseen'], m)).toEqual(['z', 'w', 'y']);
  });
  it('lists misses since a time, most recent first, once each', () => {
    expect(missedSince([a('x', 0, 1), a('y', 0.5, 5), a('x', 0, 6), a('z', 1, 7), a('old', 0, -5)], 0)).toEqual(['x', 'y']);
  });
});

describe('study time', () => {
  const now = new Date(2026, 11, 18, 15).getTime();
  it('lists calendar days ending today', () => {
    expect(lastDays(now, 3)).toEqual(['2026-12-16', '2026-12-17', '2026-12-18']);
  });
  it('counts a streak of days that met the goal, without breaking it on an unfinished today', () => {
    expect(streak({ '2026-12-16': 1800, '2026-12-17': 2000, '2026-12-18': 100 }, 30, now)).toBe(2);
    expect(streak({ '2026-12-16': 1800, '2026-12-17': 2000, '2026-12-18': 1800 }, 30, now)).toBe(3);
    expect(streak({ '2026-12-16': 1800, '2026-12-17': 10 }, 30, now)).toBe(0);
  });
  it('merges time by keeping the larger total for a day', () => {
    expect(mergeSeconds({ '2026-12-17': 50 }, { '2026-12-17': 40, '2026-12-18': 5, bad: 9 })).toEqual({ '2026-12-17': 50, '2026-12-18': 5 });
  });
});

describe('export and import', () => {
  it('importing the same answers twice keeps them once, and drops malformed ones', () => {
    const one = [a('x', 1, 1), a('y', 0, 2, 'name')];
    const merged = mergeAnswers(one, [...one, a('z', 0.5, 3), { node: 'bad' } as unknown as Answer, a('q', 2, 4)]);
    expect(merged.map((x) => x.node)).toEqual(['x', 'y', 'z']);
  });
  it('rejects files that are not progress files', () => {
    expect(() => parseProgressFile('{"format":"other"}')).toThrow(/not an AnatomyGuide/);
    const f = parseProgressFile(JSON.stringify({ format: 'anatomyguide-progress', version: 1, answers: [a('x', 1, 1)], studySeconds: {} }));
    expect(f.answers).toHaveLength(1);
  });
});

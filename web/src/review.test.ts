// The daily review: FSRS cards replayed from the answer log.
import { describe, expect, it } from 'vitest';
import { Rating, State } from 'ts-fsrs';
import { buildCards, cardId, gradesFromLog, isDue, nextCard, plan, ratingFor } from './review';
import type { Answer } from './progress';

const T0 = new Date('2026-12-01T10:00:00').getTime();
const MIN = 60_000, DAY = 86_400_000;
const all = () => true;

describe('daily review', () => {
  it('maps scores to FSRS ratings', () => {
    expect([ratingFor(0), ratingFor(0.4), ratingFor(0.5), ratingFor(0.8), ratingFor(1)]).toEqual([Rating.Again, Rating.Again, Rating.Hard, Rating.Hard, Rating.Good]);
  });
  it('makes one Identify review from a name and its follow-ups', () => {
    const log: Answer[] = [
      { t: T0, node: 'ag:x', kind: 'name', score: 1 },
      { t: T0 + MIN, node: 'ag:x', kind: 'fact', q: 'a', score: 0 },
      { t: T0 + 2 * MIN, node: 'ag:x', kind: 'fact', q: 'b', score: 1 },
      { t: T0 + 3 * MIN, node: 'ag:x', kind: 'find', score: 1 },
      { t: T0 + DAY, node: 'ag:x', kind: 'name', score: 0 },
      { t: T0 + DAY + MIN, node: 'ag:x', kind: 'fact', q: 'a', score: 1 },
    ];
    const g = gradesFromLog(log);
    expect(g.get(cardId('ag:x', 'identify'))).toEqual([{ t: T0, score: 0.75 }, { t: T0 + DAY, score: 0 }]);
    expect(g.get(cardId('ag:x', 'find'))).toEqual([{ t: T0 + 3 * MIN, score: 1 }]);
  });
  it('schedules a pass further out than a miss', () => {
    const pass = buildCards([{ t: T0, node: 'ag:a', kind: 'find', score: 1 }, { t: T0 + 15 * MIN, node: 'ag:a', kind: 'find', score: 1 }]).get('find:ag:a')!;
    const miss = buildCards([{ t: T0, node: 'ag:a', kind: 'find', score: 1 }, { t: T0 + 15 * MIN, node: 'ag:a', kind: 'find', score: 0 }]).get('find:ag:a')!;
    expect(pass.card.state).toBe(State.Review);
    expect(pass.card.due.getTime()).toBeGreaterThan(miss.card.due.getTime());
    expect(isDue(pass, T0 + 20 * MIN)).toBe(false);
    expect(isDue(miss, T0 + 20 * MIN)).toBe(true);
  });
  it('asks what is due first, then new cards up to the daily limit', () => {
    const cards = buildCards([{ t: T0, node: 'ag:a', kind: 'find', score: 0 }]);
    const now = T0 + 20 * MIN;
    const p = plan(cards, ['ag:a', 'ag:b', 'ag:c'], 3, now, all);
    expect(p.due.map((c) => c.id)).toEqual(['find:ag:a']);
    expect(p.newToday).toBe(1);
    expect(p.newLeft).toBe(2);
    expect(p.fresh.map((f) => f.node).sort()).toEqual(['ag:b', 'ag:c']);
    expect(nextCard(p, null)).toMatchObject({ node: 'ag:a', kind: 'find', isNew: false });
    // Just asked: something else first.
    expect(nextCard(p, 'find:ag:a')!.isNew).toBe(true);
  });
  it('a new structure starts with its find card; its name card comes on a later day', () => {
    expect(plan(new Map(), ['ag:a'], 5, T0, all).fresh).toEqual([{ node: 'ag:a', kind: 'find' }]);
    const cards = buildCards([{ t: T0, node: 'ag:a', kind: 'find', score: 1 }]);
    expect(plan(cards, ['ag:a'], 5, T0 + MIN, all).fresh).toEqual([]);
    expect(plan(cards, ['ag:a'], 5, T0 + DAY, all).fresh).toEqual([{ node: 'ag:a', kind: 'identify' }]);
    expect(plan(new Map(), ['ag:a', 'ag:b'], 0, T0, all).fresh).toEqual([]);
  });
  it('leaves out structures that are no longer on the model', () => {
    const cards = buildCards([{ t: T0, node: 'ag:gone', kind: 'find', score: 0 }]);
    expect(plan(cards, [], 10, T0 + DAY, (n) => n !== 'ag:gone').due).toEqual([]);
  });
});

describe('review areas', () => {
  it('asks due cards only inside the chosen areas, and counts the rest', async () => {
    const { plan } = await import('./review');
    const { buildCards } = await import('./review');
    const day = 864e5, t0 = Date.UTC(2026, 0, 1, 12);
    const log = ['ag:a', 'ag:b'].map((node) => ({ t: t0, kind: 'find', node, score: 1 }));
    const cards = buildCards(log as never);
    const later = t0 + 30 * day;
    const all = plan(cards, [], 10, later, () => true);
    expect(all.due.length).toBe(2);
    const some = plan(cards, [], 10, later, () => true, (n) => n === 'ag:a');
    expect(some.due.map((c) => c.node)).toEqual(['ag:a']);
    expect(some.dueElsewhere).toBe(1);
  });
});

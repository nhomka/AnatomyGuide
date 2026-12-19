// Daily review: spaced repetition with FSRS (the scheduler modern Anki uses), worked out from
// the answer log. Nothing extra is saved: replaying the log gives every card's schedule, so
// export and import carry it too. Pure logic, kept free of React so it can be unit tested.
import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from 'ts-fsrs';
import { startOfDay, type Answer } from './progress';

/** A card is one structure asked one way: find it on the model, or name it (with its facts). */
export type CardKind = 'find' | 'identify';
export const cardId = (node: string, kind: CardKind) => `${kind}:${node}`;

export interface ReviewCard {
  id: string;
  node: string;
  kind: CardKind;
  card: Card; // FSRS state after the last review
  reviews: number;
  first: number; // when it was first answered (ms)
}

export const scheduler = fsrs(generatorParameters({ enable_fuzz: false, request_retention: 0.9 }));

/** Below half marks is a lapse; full (or nearly full) marks is a pass; in between is a hard pass. */
export function ratingFor(score: number): Grade {
  return score >= 0.9 ? Rating.Good : score >= 0.5 ? Rating.Hard : Rating.Again;
}

/** An Identify round: the name answer, then the follow-ups on the same structure within this long. */
const ROUND_MS = 30 * 60 * 1000;

/**
 * Graded reviews per card, oldest first. A Find answer is one review. An Identify round is one
 * review: a missed name counts as missed; a named structure scores the average of the name and
 * its follow-up questions.
 */
export function gradesFromLog(log: Answer[]): Map<string, { t: number; score: number }[]> {
  const out = new Map<string, { t: number; score: number }[]>();
  const push = (id: string, t: number, score: number) => out.set(id, [...(out.get(id) ?? []), { t, score }]);
  const open = new Map<string, { t: number; name: number; facts: number[] }>();
  const close = (node: string) => {
    const r = open.get(node);
    if (!r) return;
    open.delete(node);
    const facts = r.facts.length ? r.facts.reduce((s, x) => s + x, 0) / r.facts.length : null;
    push(cardId(node, 'identify'), r.t, r.name < 0.5 || facts === null ? r.name : (r.name + facts) / 2);
  };
  for (const a of [...log].sort((x, y) => x.t - y.t)) {
    if (a.kind === 'find') { push(cardId(a.node, 'find'), a.t, a.score); continue; }
    const r = open.get(a.node);
    if (r && a.t - r.t > ROUND_MS) close(a.node);
    if (a.kind === 'name') { close(a.node); open.set(a.node, { t: a.t, name: a.score, facts: [] }); }
    else if (open.has(a.node)) open.get(a.node)!.facts.push(a.score);
  }
  for (const node of [...open.keys()]) close(node);
  return out;
}

/** Every card that has been answered at least once, with its FSRS schedule. */
export function buildCards(log: Answer[]): Map<string, ReviewCard> {
  const cards = new Map<string, ReviewCard>();
  for (const [id, grades] of gradesFromLog(log)) {
    const [kind, ...rest] = id.split(':');
    let card = createEmptyCard(new Date(grades[0].t));
    for (const g of grades) card = scheduler.next(card, new Date(g.t), ratingFor(g.score)).card;
    cards.set(id, { id, node: rest.join(':'), kind: kind as CardKind, card, reviews: grades.length, first: grades[0].t });
  }
  return cards;
}

export function endOfDay(t: number): number {
  const d = new Date(t); d.setHours(23, 59, 59, 999); return d.getTime();
}

/** A card in review is due any time on its due day; one still being learned is due to the minute. */
export function isDue(c: ReviewCard, now: number): boolean {
  return c.card.due.getTime() <= (c.card.state === State.Review ? endOfDay(now) : now);
}

/** How likely you are to recall it now (0 to 1), by the FSRS memory model. */
export function recall(c: ReviewCard, now: number): number {
  return scheduler.get_retrievability(c.card, new Date(now), false) as number;
}

/** A shuffle that stays the same all day, so new cards come in a steady order. */
export function dayShuffle<T>(items: T[], now: number): T[] {
  let seed = startOfDay(now) / 86400000 | 0;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export interface ReviewPlan {
  due: ReviewCard[]; // due now, most overdue first
  newLeft: number; // new cards still allowed today
  fresh: { node: string; kind: CardKind }[]; // the new cards that would come next, in order
  newToday: number; // cards first answered today
  dueLater: number; // cards in review that come due later today (learning steps)
  dueElsewhere: number; // due now but outside the chosen study areas, so not asked
}

/**
 * What the daily review asks now. `pool` is where new cards come from (the current topic, or
 * everything); `available` says whether a structure can still be asked (it has a model).
 */
export function plan(cards: Map<string, ReviewCard>, pool: string[], newPerDay: number, now: number, available: (node: string) => boolean,
  inScope: (node: string) => boolean = () => true): ReviewPlan {
  const all = [...cards.values()].filter((c) => available(c.node));
  const dueElsewhere = all.filter((c) => isDue(c, now) && !inScope(c.node)).length;
  const due = all.filter((c) => isDue(c, now) && inScope(c.node)).sort((a, b) => a.card.due.getTime() - b.card.due.getTime());
  const today = startOfDay(now);
  const newToday = all.filter((c) => c.first >= today).length;
  const newLeft = Math.max(0, newPerDay - newToday);
  const fresh: { node: string; kind: CardKind }[] = [];
  // Learn to find a structure first; its name card comes on a later day, so the answer to one
  // isn't still on screen for the other.
  const startedBefore = (node: string, kind: CardKind) => { const c = cards.get(cardId(node, kind)); return !!c && c.first < today; };
  for (const node of dayShuffle(pool, now)) {
    if (fresh.length >= newLeft) break;
    if (!available(node)) continue;
    if (!cards.has(cardId(node, 'find')) && !cards.has(cardId(node, 'identify'))) fresh.push({ node, kind: 'find' });
    else if (!cards.has(cardId(node, 'identify')) && startedBefore(node, 'find')) fresh.push({ node, kind: 'identify' });
    else if (!cards.has(cardId(node, 'find')) && startedBefore(node, 'identify')) fresh.push({ node, kind: 'find' });
  }
  const dueLater = all.filter((c) => !isDue(c, now) && inScope(c.node) && c.card.due.getTime() <= endOfDay(now)).length;
  return { due, newLeft: fresh.length, fresh, newToday, dueLater, dueElsewhere };
}

/** The next card to ask: what is due (not the one just asked, if there is another), then something new. */
export function nextCard(p: ReviewPlan, last: string | null): { node: string; kind: CardKind; isNew: boolean } | null {
  const due = p.due.find((c) => c.id !== last);
  if (due) return { node: due.node, kind: due.kind, isNew: false };
  const fresh = p.fresh.find((f) => cardId(f.node, f.kind) !== last);
  if (fresh) return { ...fresh, isNew: true };
  // Only the card just asked is left: ask it again.
  if (p.due[0]) return { node: p.due[0].node, kind: p.due[0].kind, isNew: false };
  return p.fresh[0] ? { ...p.fresh[0], isNew: true } : null;
}

/** Cards coming due on each of the next `days` days (today first, counting what is due now). */
export function forecast(cards: Map<string, ReviewCard>, now: number, days: number, available: (node: string) => boolean,
  inScope: (node: string) => boolean = () => true): number[] {
  const out = new Array(days).fill(0);
  const today = startOfDay(now);
  for (const c of cards.values()) {
    if (!available(c.node) || !inScope(c.node)) continue;
    const d = Math.max(0, Math.floor((startOfDay(c.card.due.getTime()) - today) / 86400000));
    if (d < days) out[d]++;
  }
  return out;
}

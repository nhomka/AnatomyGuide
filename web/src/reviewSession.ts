// Running the daily review: it asks each card with the existing quiz modes (Find for a find
// card, Identify for an identify card), switching between them as the cards come up.
import { useEffect, useMemo, useState } from 'react';
import type { Dataset } from './data';
import { quizPool } from './quiz';
import { applyQuizView } from './quizView';
import { exitContext } from './context';
import { buildCards, cardId, nextCard, plan, type ReviewPlan } from './review';
import { useStore } from './store';
import { useStudy } from './study';
import { areaNodes } from './topics';
import type { Answer } from './progress';

/** A structure can be reviewed while it is in the dataset and on the model. */
export const canAsk = (ds: Dataset) => (node: string) => ds.nodes.has(node) && ds.meshesByNode.has(node);

/** Find: ask for `id`, after taking away what the last question added to the view. */
export function askFind(ds: Dataset, id: string, scope: Set<string> | null, keep = 50) {
  exitContext();
  const st = useStore.getState();
  applyQuizView(ds, id, scope, true);
  st.set({ related: [], relatedFocus: [], peek: null, wrongFlash: null });
  st.setQuiz({ target: id, verdict: null, revealed: false, recent: [...st.quiz.recent, id].slice(-Math.max(1, keep)), shownAt: Date.now() });
  if (st.sliceQuiz.on) useStore.setState((s) => ({ aimToken: s.aimToken + 1, sliceMiss: null }));
}

/** Identify: show `id` to be named. On a cut face its layer must be solid to be capped; otherwise a ghost layer is enough. */
export function askIdentify(ds: Dataset, id: string, scope: Set<string> | null, keep = 50) {
  exitContext();
  const st = useStore.getState();
  st.set({ selectedNode: null, selectedMesh: null, related: [], relatedFocus: [], peek: null });
  applyQuizView(ds, id, scope, st.sliceQuiz.on);
  st.setIdentify({ target: id, recent: [...st.identify.recent, id].slice(-Math.max(1, keep)), shownAt: Date.now() });
  if (st.sliceQuiz.on) useStore.setState((s) => ({ aimToken: s.aimToken + 1, sliceMiss: null }));
  else useStore.setState((s) => ({ focusToken: s.focusToken + 1 }));
}

/**
 * Where new cards come from: the chosen study areas, with the quiz modes' confidence filter.
 * With no areas chosen, everything on the model (the rest of the body only while it is shown).
 */
export function reviewPool(ds: Dataset): string[] {
  const st = useStore.getState();
  const areas = areaNodes(ds, useStudy.getState().settings.areas);
  return quizPool(ds, st.filter, areas, st.wholeBody).map((n) => n.id);
}

/** Which due cards are asked: those in the chosen areas, unless cards from elsewhere are let in. */
export function reviewScope(ds: Dataset): (node: string) => boolean {
  const { areas, reviewOutside } = useStudy.getState().settings;
  const only = reviewOutside ? null : areaNodes(ds, areas);
  return only ? (n) => only.has(n) : () => true;
}

export function reviewPlan(ds: Dataset, log: Answer[], now = Date.now()): ReviewPlan {
  return plan(buildCards(log), reviewPool(ds), useStudy.getState().settings.newPerDay, now, canAsk(ds), reviewScope(ds));
}

/** Asks the next card of the daily review, or marks the review done. */
export function reviewNext(ds: Dataset) {
  const st = useStore.getState();
  const r = st.review ?? { last: null, done: false, isNew: false, count: 0 };
  const c = nextCard(reviewPlan(ds, useStudy.getState().log), r.last);
  if (!c) { st.set({ review: { ...r, done: true } }); return; }
  // Cards can come from several topics, so the view isn't limited to one.
  if (c.kind === 'find') askFind(ds, c.node, null); else askIdentify(ds, c.node, null);
  st.set({ review: { last: cardId(c.node, c.kind), done: false, isNew: c.isNew, count: r.count + 1 }, mode: c.kind === 'find' ? 'quiz' : 'identify' });
}

export function startReview(ds: Dataset) {
  useStore.getState().set({ review: { last: null, done: false, isNew: false, count: 0 } });
  reviewNext(ds);
}

export function endReview() {
  useStore.getState().set({ review: null });
}

/** The review plan, kept current as answers come in (and once a minute, for learning steps). */
export function useReviewPlan(ds: Dataset): ReviewPlan {
  const log = useStudy((s) => s.log);
  const newPerDay = useStudy((s) => s.settings.newPerDay);
  const areas = useStudy((s) => s.settings.areas);
  const outside = useStudy((s) => s.settings.reviewOutside);
  const filter = useStore((s) => s.filter);
  const wholeBody = useStore((s) => s.wholeBody);
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 60_000); return () => clearInterval(t); }, []);
  return useMemo(() => reviewPlan(ds, log), [ds, log, newPerDay, areas, outside, filter, wholeBody, tick]); // eslint-disable-line react-hooks/exhaustive-deps
}

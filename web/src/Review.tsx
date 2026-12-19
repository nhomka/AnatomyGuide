// The daily review's controls: the nav button with today's count, the bar shown above the
// question while it runs, and its section in the Progress panel.
import type { Dataset } from './data';
import { useStore } from './store';
import { useStudy } from './study';
import { endReview, startReview, useReviewPlan } from './reviewSession';
import { buildCards, forecast } from './review';
import { canAsk, reviewScope } from './reviewSession';
import { useEffect, useMemo, useRef, useState } from 'react';
import { NodeInfo } from './App';
import { clearShown } from './related';
import { savePlace } from './nav';
import { ContextButton } from './ContextPanel';
import { areasLabel } from './topics';
import { AreaTree, areaCount } from './Areas';

export function ReviewButton({ ds }: { ds: Dataset }) {
  const review = useStore((s) => s.review);
  const p = useReviewPlan(ds);
  const n = p.due.length + p.newLeft;
  return (
    <button className={review ? 'on' : ''} title={`${p.due.length} due, ${p.newLeft} new`} onClick={() => { if (!review) { savePlace(); startReview(ds); } }}>
      Daily review{n ? <span className="count">{n}</span> : null}
    </button>
  );
}

/** Above the question while the review runs: how much is left, and a way out. */
export function ReviewBar({ ds }: { ds: Dataset }) {
  const review = useStore((s) => s.review);
  const areas = useStudy((s) => s.settings.areas);
  const [choosing, setChoosing] = useState(false);
  const p = useReviewPlan(ds);
  if (!review) return null;
  if (review.done) {
    return (
      <div className="reviewbar done">
        <b>Daily review done.</b> {p.dueLater ? `${p.dueLater} card${p.dueLater === 1 ? '' : 's'} you are still learning will come back later today.` : 'Nothing else is due today.'}{' '}
        <button className="link" onClick={endReview}>Close</button>
      </div>
    );
  }
  return (
    <div className="reviewbar">
      <b>Daily review</b>{review.isNew ? <span className="badge none">new</span> : null} · {p.due.length} due · {p.newLeft} new left
      <span className="muted"> · from {areasLabel(ds, areas, 2)}</span>{' '}
      <button className="link" onClick={() => setChoosing((x) => !x)}>{choosing ? 'Done choosing' : 'Choose areas'}</button>{' '}
      <button className="link" onClick={endReview}>End review</button>
      {choosing && <ReviewAreas ds={ds} elsewhere={p.dueElsewhere} />}
    </div>
  );
}

/** Progress panel: today's review, the week ahead, and the new-cards setting. */
export function ReviewSection({ ds }: { ds: Dataset }) {
  const log = useStudy((s) => s.log);
  const newPerDay = useStudy((s) => s.settings.newPerDay);
  const areas = useStudy((s) => s.settings.areas);
  const outside = useStudy((s) => s.settings.reviewOutside);
  const [choosing, setChoosing] = useState(false);
  const p = useReviewPlan(ds);
  const cards = useMemo(() => buildCards(log), [log]);
  const ahead = useMemo(() => forecast(cards, Date.now(), 7, canAsk(ds), reviewScope(ds)), [cards, ds, areas, outside]); // eslint-disable-line react-hooks/exhaustive-deps
  const learned = [...cards.values()].filter((c) => canAsk(ds)(c.node)).length;
  const max = Math.max(1, ...ahead);
  return (
    <section>
      <h3>Daily review</h3>
      <p className="areasline">From <b>{areasLabel(ds, areas)}</b>{areas.length ? <span className="muted"> ({areaCount(ds, areas)} structures)</span> : null}{' '}
        <button className="link" onClick={() => setChoosing((x) => !x)}>{choosing ? 'Done choosing' : 'Choose areas'}</button></p>
      {choosing && <ReviewAreas ds={ds} elsewhere={p.dueElsewhere} />}
      <p><b>{p.due.length}</b> due now · <b>{p.newLeft}</b> new left today · {learned} cards started{p.dueElsewhere ? <span className="muted"> · {p.dueElsewhere} due in other areas</span> : null}</p>
      <div className="days forecast" aria-label="Cards due, next 7 days">
        {ahead.map((n, i) => <div key={i} className="day" title={`${i === 0 ? 'Today' : `In ${i} day${i === 1 ? '' : 's'}`}: ${n}`}><span style={{ height: `${(n / max) * 100}%` }} /></div>)}
      </div>
      <p className="hint">Due over the next 7 days, today first. Each structure has two cards, find it and then (from the next day) name it, scheduled by FSRS from your answers in any mode: a miss brings a card back within minutes, a pass pushes it further out.</p>
      <div className="settings">
        <label>New cards a day <input type="number" min={0} max={100} value={newPerDay}
          onChange={(e) => useStudy.getState().setSettings({ newPerDay: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} /></label>
        <button className="primary" onClick={() => startReview(ds)} disabled={!p.due.length && !p.newLeft}>Start review</button>
      </div>
    </section>
  );
}

/** Choosing the areas the daily review asks from. */
function ReviewAreas({ ds, elsewhere }: { ds: Dataset; elsewhere: number }) {
  const areas = useStudy((s) => s.settings.areas);
  const outside = useStudy((s) => s.settings.reviewOutside);
  const studySet = useStore((s) => s.studySet);
  const setAreas = (ids: string[]) => useStudy.getState().setSettings({ areas: ids });
  return (
    <div className="reviewareas">
      <p className="hint">New cards come only from the areas you tick, and only their due cards are asked. Tick nothing to review everything. Your choice is saved in this browser.</p>
      <AreaTree ds={ds} chosen={areas} onChoose={setAreas} />
      <div className="actions">
        {studySet?.kind === 'topic' && !(areas.length === 1 && areas[0] === studySet.id) && <button onClick={() => setAreas([studySet.id])}>Just the topic I'm studying</button>}
        {areas.length > 0 && <button onClick={() => setAreas([])}>Clear (review everything)</button>}
      </div>
      {areas.length > 0 && (
        <label><input type="checkbox" checked={outside} onChange={(e) => useStudy.getState().setSettings({ reviewOutside: e.target.checked })} />
          {' '}Also ask cards that come due in other areas{!outside && elsewhere ? ` (${elsewhere} due now)` : ''}</label>
      )}
      <p className="hint">Cards left out wait for you; FSRS schedules them from when you next answer them, so a long gap just means a harder first review.</p>
    </div>
  );
}

/** A condition opened from a quiz question (an "Affected by" link, a name in a note): shown above the question. */
export function Peek({ ds }: { ds: Dataset }) {
  const peek = useStore((s) => s.peek);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (peek) ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [peek]);
  const node = peek ? ds.nodes.get(peek) : null;
  if (!node) return null;
  return (
    <div className="peek" ref={ref}>
      <div className="peekhead"><span className="muted">{node.kind === 'pathology' ? 'Condition · what it affects is in green' : 'Linked structure'}</span> <ContextButton ds={ds} id={node.id} /> <button className="link" onClick={clearShown}>Back to the question</button></div>
      <NodeInfo ds={ds} node={node} nav={false} />
    </div>
  );
}

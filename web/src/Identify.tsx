// Identify mode: a structure is highlighted, you type its name, then answer
// follow-up questions built from the dataset (systems, innervation, foramina, ...).
import { useEffect, useMemo, useState } from 'react';
import type { Dataset, GraphNode } from './data';
import { useStore } from './store';
import { pickNext, quizPool, type ConfidenceFilter } from './quiz';
import { buildQuestions, checkName, onModel, gradeAttempt, parseCnNumber, relation, type Fact, type Feedback, type Question } from './identify';
import { Badge, NodeInfo, StudySetLine } from './App';
import { useStudy } from './study';
import { studySetNodes } from './topics';
import { clearShown, goTo, showOnModel } from './related';
import { askIdentify, reviewNext } from './reviewSession';
import { Peek, ReviewBar } from './Review';
import { LinkedText } from './Linked';
import { ContextButton } from './ContextPanel';
import { MixupLine } from './Mixups';
import { SliceQuizOptions, hasBody } from './SlicePanel';

export function Identify({ ds, active }: { ds: Dataset; active: boolean }) {
  const identify = useStore((s) => s.identify);
  const filter = useStore((s) => s.filter);
  const studySet = useStore((s) => s.studySet);
  const wholeBody = useStore((s) => s.wholeBody);
  const onCut = useStore((s) => s.sliceQuiz.on);
  const sliceMiss = useStore((s) => s.sliceMiss);
  const pool = useMemo(() => quizPool(ds, filter, studySetNodes(ds, studySet), wholeBody).filter((n) => !onCut || hasBody(ds, n.id)), [ds, filter, studySet, wholeBody, onCut]);
  const target = identify.target ? ds.nodes.get(identify.target) ?? null : null;

  const next = () => {
    const st = useStore.getState();
    if (st.review) { reviewNext(ds); return; }
    const n = pickNext(pool, st.identify.recent);
    if (!n) return;
    // What the last question added to the view is taken away first.
    askIdentify(ds, n.id, studySetNodes(ds, st.studySet), pool.length);
  };
  useEffect(() => { if (active && onCut && sliceMiss && sliceMiss === identify.target) next(); }, [sliceMiss]); // eslint-disable-line react-hooks/exhaustive-deps
  // Only while this mode is in use: the panel stays mounted, hidden, in the other modes.
  useEffect(() => {
    if (!active) return;
    const st = useStore.getState();
    const t = st.identify.target;
    if (st.review ? !t : (!t || !pool.some((n) => n.id === t))) next();
    else useStore.setState((s) => ({ focusToken: s.focusToken + 1 }));
  }, [pool, active]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Scores one step and saves it: the name step (q undefined) or a follow-up question. */
  const score = (points: number, q?: string, wrong?: string) => {
    const st = useStore.getState();
    const sc = st.identify.score;
    st.setIdentify({ score: { points: sc.points + points, max: sc.max + 1 } });
    if (st.identify.target) useStudy.getState().record({
      node: st.identify.target, kind: q ? 'fact' : 'name', score: points, ...(q ? { q } : { ms: Date.now() - st.identify.shownAt }), ...(wrong ? { wrong } : {}),
    });
  };
  const { points, max } = identify.score;
  return (
    <div className="panel">
      <h2>Identify</h2>
      <ReviewBar ds={ds} />
      <Peek ds={ds} />
      <div className="score">Score: {Math.round(points * 10) / 10} / {max}
        <button className="link" onClick={() => useStore.getState().setIdentify({ score: { points: 0, max: 0 } })}>reset</button>
      </div>
      {target ? <Round key={identify.recent.join('|')} ds={ds} target={target} filter={filter} onScore={score} onNext={next} />
        : <p>No structures match this filter.</p>}
      <SliceQuizOptions />
      <StudySetLine />
      <label className="filter">Ask about facts with
        <select value={filter} onChange={(e) => useStore.getState().set({ filter: e.target.value as ConfidenceFilter })}>
          <option value="high">High confidence only</option>
          <option value="high+moderate">High and moderate</option>
          <option value="all">All, including contested</option>
        </select>
      </label>
      <p className="hint">{pool.length} structures in the pool. Answers accept synonyms, CN numbers (CN 12, XII), common abbreviations and small typos. A broad or incomplete answer gets a "yes, and" nudge. Facts below the filter are never asked; they're shown after the answer, marked "not asked".</p>
    </div>
  );
}

function Round({ ds, target, filter, onScore, onNext }: { ds: Dataset; target: GraphNode; filter: ConfidenceFilter; onScore: (p: number, q?: string, wrong?: string) => void; onNext: () => void }) {
  const questions = useMemo(() => buildQuestions(ds, target, filter), [ds, target, filter]);
  const [named, setNamed] = useState(false);
  const [step, setStep] = useState(0); // index into questions once named
  const [finished, setFinished] = useState(false);
  const advance = (points: number) => {
    clearShown();
    onScore(points, questions[step].id);
    if (step + 1 < questions.length) setStep(step + 1); else setFinished(true);
  };
  return (
    <>
      {!named ? (
        <NameStep ds={ds} target={target} onDone={(p, wrong) => { onScore(p, undefined, wrong); setNamed(true); if (!questions.length) setFinished(true); }} />
      ) : (
        <p className="prompt">{target.name} <Badge c={target.confidence} /></p>
      )}
      {named && !finished && questions[step] && (
        <>
          <p className="muted">Question {step + 1} of {questions.length}</p>
          <QuestionStep key={questions[step].id} ds={ds} q={questions[step]} onDone={advance} />
        </>
      )}
      {named && finished && <p className="ok">{questions.length ? 'All questions done for this structure.' : 'The dataset has no follow-up facts for this structure yet.'}</p>}
      <div className="actions">
        {named && !finished && <button onClick={() => setFinished(true)}>Skip the rest</button>}
        {finished && <ContextButton ds={ds} id={target.id} />}
        <button className={finished ? 'primary' : ''} onClick={onNext}>{named ? 'Next structure' : 'Skip'}</button>
      </div>
      {finished && <MixupLine ds={ds} node={target.id} />}
      {finished && <NodeInfo ds={ds} node={target} />}
    </>
  );
}

type NameFeedback =
  | { kind: 'close'; node: GraphNode }
  | { kind: 'more'; text: string }
  | { kind: 'wrong'; text: string };

function NameStep({ ds, target, onDone: done }: { ds: Dataset; target: GraphNode; onDone: (points: number, wrong?: string) => void }) {
  const [wrong, setWrong] = useState<string | undefined>(); // the first other structure named, for the progress log
  const onDone = (p: number) => done(p, wrong);
  const [text, setText] = useState('');
  const [fb, setFb] = useState<NameFeedback | null>(null);
  const [tries, setTries] = useState(0);
  const [prompted, setPrompted] = useState(false); // a "yes, and" keeps full credit for the follow-up
  const credit = (t: number) => (t === 0 || prompted ? 1 : 0.5);
  const check = () => {
    const m = checkName(ds, target, text);
    setTries(tries + 1);
    if (m.kind === 'exact') { onDone(credit(tries)); return; }
    if (m.kind === 'close') { setFb({ kind: 'close', node: m.node }); return; }
    if (m.kind === 'partial') { setPrompted(true); setFb({ kind: 'more', text: `Yes, "${m.typed}" is part of its name. Can you give the full name?` }); return; }
    if (m.kind === 'other') {
      const rel = relation(ds, m.node, target);
      if (rel === 'broader') { setPrompted(true); setFb({ kind: 'more', text: `Yes, it's part of the ${m.node.name}. Which part exactly?` }); return; }
      if (rel === 'narrower') { setPrompted(true); setFb({ kind: 'more', text: `The ${m.node.name} is part of it, but the highlight is the whole structure. What is it?` }); return; }
      if (!wrong) setWrong(m.node.id);
      setFb({ kind: 'wrong', text: `That's the ${m.node.name}, a different structure. Try again.` }); return;
    }
    setFb({ kind: 'wrong', text: "That doesn't match anything in the dataset. Try again, or show the answer." });
  };
  return (
    <>
      <p className="prompt">What is the highlighted structure?</p>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) check(); }}>
        <input autoFocus type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type its name, e.g. hypoglossal or CN XII" aria-label="Structure name" />
      </form>
      {fb?.kind === 'close' && (
        <p>Did you mean <b>{fb.node.name}</b>?{' '}
          <button className="link" onClick={() => onDone(credit(tries - 1))}>Yes</button>{' '}
          <button className="link" onClick={() => setFb(null)}>No</button></p>
      )}
      {fb?.kind === 'more' && <p className="more">{fb.text}</p>}
      {fb?.kind === 'wrong' && <p className="bad">{fb.text}</p>}
      <div className="actions">
        <button className="primary" disabled={!text.trim()} onClick={check}>Check</button>
        <button onClick={() => onDone(0)}>Show answer</button>
      </div>
      <p className="hint">{useStore.getState().sliceQuiz.on ? 'Its cut face is drawn in blue (both sides, where the plane crosses both).' : 'The structure is drawn in blue, on top of whatever covers it, on both sides where there are two. Rotate to look at it.'}{tries > 0 && !prompted ? ' A right answer after a miss scores half.' : ''}</p>
    </>
  );
}

function QuestionStep({ ds, q, onDone }: { ds: Dataset; q: Question; onDone: (points: number) => void }) {
  if (q.kind === 'list') return <ListStep ds={ds} q={q} onDone={onDone} />;
  if (q.kind === 'choice') return <ChoiceStep q={q} onDone={onDone} />;
  if (q.kind === 'number') return <NumberStep q={q} onDone={onDone} />;
  return <RecallStep ds={ds} q={q} onDone={onDone} />;
}

function FactRow({ ds, f, mark }: { ds: Dataset; f: Fact; mark: string }) {
  if (f.node.kind === 'pathology') {
    return <li>{mark} <button className="link" title="Open this condition" onClick={() => goTo(ds, f.node.id)}>{f.node.name}</button> <Badge c={f.confidence} />{f.confidence_note && <p className="note">{f.confidence_note}</p>}</li>;
  }
  const where = onModel(ds, f.node.id);
  const shown = useStore((s) => s.relatedFocus.length === 1 && s.relatedFocus[0] === where?.node);
  return (
    <li>{mark} {where ? <button className={`link${shown ? ' current' : ''}`} title={where.via ? `Not on the model itself: shows the ${where.via.name}` : 'Show it on the model'}
      onClick={() => showOnModel(ds, [where.node])}>{f.node.name}</button> : f.node.name}
      {where?.via && shown && <span className="muted"> (shown: the {where.via.name}; the {f.node.name} itself isn't on the model yet)</span>}{f.via && <span className="muted"> ({f.edge.type === 'origin' || f.edge.type === 'insertion' ? 'on the' : 'via the'} {f.via.name})</span>}{f.edge.qualifiers && !f.via && <span className="muted"> ({Object.values(f.edge.qualifiers).map(String).join(', ')})</span>} <Badge c={f.confidence} />
      {f.confidence_note && <p className="note">{f.confidence_note}</p>}</li>
  );
}

function FeedbackLine({ f, onAccept, accepted }: { f: Feedback; onAccept: (n: GraphNode) => void; accepted?: boolean }) {
  if (f.kind === 'hit') return <li className="ok">✓ {f.node.name}</li>;
  if (f.kind === 'close' && accepted) return <li className="ok">✓ {f.node.name} <span className="muted">(you wrote "{f.typed}")</span></li>;
  if (f.kind === 'close') return <li>"{f.typed}": did you mean <b>{f.node.name}</b>? <button className="link" onClick={() => onAccept(f.node)}>Yes</button></li>;
  if (f.kind === 'more') {
    const text = f.why === 'broader' ? `Yes, it's in the ${f.said!.name}. Can you be more specific?`
      : f.why === 'narrower' ? `Yes, the ${f.said!.name} is part of an answer. Can you name the whole structure?`
      : `Yes, "${f.typed}" is part of an answer's name. Can you give the full name?`;
    return <li className="more">{text}</li>;
  }
  return <li className="bad">"{f.typed}"{f.said && normalizeName(f.typed) !== normalizeName(f.said.name) ? ` (${f.said.name})` : ''}: not one of the dataset's answers here.</li>;
}
const normalizeName = (s: string) => s.toLowerCase().trim();

function ListStep({ ds, q, onDone }: { ds: Dataset; q: Extract<Question, { kind: 'list' }>; onDone: (points: number) => void }) {
  const [text, setText] = useState('');
  const [credit, setCredit] = useState<Record<string, number>>({}); // node id -> points earned
  const [prompted, setPrompted] = useState<string[]>([]); // answers the learner was nudged toward ("yes, and")
  const [attempt, setAttempt] = useState(0);
  const [last, setLast] = useState<Feedback[]>([]);
  const [finished, setFinished] = useState(false);
  const open = q.expected.map((f) => f.node).filter((n) => credit[n.id] == null);
  const award = (ids: string[], a: number, extraPrompted: string[] = []) => {
    const next = { ...credit };
    for (const id of ids) next[id] = a === 0 || prompted.includes(id) || extraPrompted.includes(id) ? 1 : 0.5;
    setCredit(next);
    if (Object.keys(next).length === q.expected.length) setFinished(true);
  };
  const check = () => {
    if (!text.trim()) return;
    const fb = gradeAttempt(ds, open, text);
    const nudged = fb.flatMap((f) => (f.kind === 'more' ? [f.node.id] : []));
    setPrompted([...prompted, ...nudged]);
    award(fb.flatMap((f) => (f.kind === 'hit' ? [f.node.id] : [])), attempt);
    setLast(fb); setAttempt(attempt + 1); setText('');
  };
  const total = Object.values(credit).reduce((a, b) => a + b, 0);
  const many = q.expected.length > 1;
  // Right answers so far stay listed, in the order named; the last try's remarks show beneath them.
  const named = Object.keys(credit).map((id) => q.expected.find((f) => f.node.id === id)!.node);
  const shownFeedback = last.filter((f) => f.kind !== 'hit' && !(f.kind === 'close' && credit[f.node.id] != null));
  // Long lists the dataset doesn't hold in full: full credit for any three.
  const goal = q.openEnded ? Math.min(3, q.expected.length) : q.expected.length;
  return (
    <>
      <p className="prompt">{q.prompt}</p>
      {(many || q.openEnded) && <p className="muted">The dataset lists {q.expected.length}{q.openEnded ? ' so far' : ''}.{goal < q.expected.length ? ` Name at least ${goal} for full credit.` : many ? ' Name as many as you can.' : ''}</p>}
      {/* Once the answer list is shown it carries the ticks, so only the remarks stay here. */}
      {!finished && named.length > 0 && (
        <ul className="feedback">{named.map((n) => <li key={n.id} className="ok">✓ {n.name}{credit[n.id] < 1 ? <span className="muted"> (half credit)</span> : null}</li>)}</ul>
      )}
      {shownFeedback.length > 0 && (
        <ul className="feedback">{shownFeedback.map((f, i) => <FeedbackLine key={i} f={f} accepted={f.kind === 'close' && credit[f.node.id] != null} onAccept={(n) => award([n.id], attempt - 1)} />)}</ul>
      )}
      {last.some((f) => f.kind === 'unlisted') && q.openEnded && (
        <p className="hint">The dataset's list here isn't complete yet, so an answer it doesn't list isn't necessarily wrong. It just can't be graded.</p>
      )}
      {!finished ? (
        <>
          {attempt > 0 && open.length > 0 && many && <p className="muted">{q.expected.length - open.length} of {q.expected.length} so far. Add more, or show the answer.</p>}
          <textarea autoFocus rows={many ? 2 : 1} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); check(); } }}
            placeholder={many ? 'Separate answers with commas' : 'Type your answer'} aria-label="Answer" />
          <div className="actions">
            <button className="primary" disabled={!text.trim()} onClick={check}>Check</button>
            <button onClick={() => setFinished(true)}>{Object.keys(credit).length >= goal ? 'Done, show the rest' : 'Show answer'}</button>
          </div>
          {attempt > 0 && <p className="hint">Answers on a later try score half, except after a "yes, and" nudge.</p>}
        </>
      ) : (
        <>
          <ShowAll ds={ds} facts={[...q.expected, ...q.extra]} />
          <ul className="edges answers">
            {q.expected.map((f) => <FactRow key={f.node.id} ds={ds} f={f} mark={credit[f.node.id] != null ? '✓' : '○'} />)}
          </ul>
          {q.extra.length > 0 && (
            <>
              <p className="muted">Also in the dataset, below your confidence filter (not asked):</p>
              <ul className="edges">{q.extra.map((f) => <FactRow key={f.node.id} ds={ds} f={f} mark="·" />)}</ul>
            </>
          )}
          <p className={total >= goal ? 'ok' : 'muted'}>{Object.keys(credit).length} of {q.expected.length} named{total < Object.keys(credit).length ? ` (${Math.round(total * 10) / 10} points)` : ''}.</p>
          <div className="actions">
            <button className="primary" autoFocus onClick={() => onDone(Math.min(1, total / goal))}>Next question</button>
          </div>
        </>
      )}
    </>
  );
}

function Confidence({ q }: { q: { confidence: GraphNode['confidence']; confidence_note?: string } }) {
  return <> <Badge c={q.confidence} />{q.confidence_note && <p className="note">{q.confidence_note}</p>}</>;
}

function ChoiceStep({ q, onDone }: { q: Extract<Question, { kind: 'choice' }>; onDone: (points: number) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <>
      <p className="prompt">{q.prompt}</p>
      <div className="actions">
        {q.options.map((o) => (
          <button key={o} disabled={!!picked} className={picked && o === q.answer ? 'primary' : ''} onClick={() => setPicked(o)}>{o}</button>
        ))}
      </div>
      {picked && (
        <>
          <p className={picked === q.answer ? 'ok' : 'bad'}>{picked === q.answer ? 'Correct' : 'Not quite'}: {q.answer}.<Confidence q={q} /></p>
          <div className="actions"><button className="primary" autoFocus onClick={() => onDone(picked === q.answer ? 1 : 0)}>Next question</button></div>
        </>
      )}
    </>
  );
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
function NumberStep({ q, onDone }: { q: Extract<Question, { kind: 'number' }>; onDone: (points: number) => void }) {
  const [text, setText] = useState('');
  const [got, setGot] = useState<boolean | null>(null);
  return (
    <>
      <p className="prompt">{q.prompt}</p>
      {got === null ? (
        <form onSubmit={(e) => { e.preventDefault(); setGot(parseCnNumber(text) === q.answer); }}>
          <input autoFocus type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="12 or XII" aria-label="Cranial nerve number" />
          <div className="actions"><button className="primary" type="submit" disabled={!text.trim()}>Check</button></div>
        </form>
      ) : (
        <>
          <p className={got ? 'ok' : 'bad'}>{got ? 'Correct' : 'Not quite'}: CN {ROMAN[q.answer] ?? q.answer} ({q.answer}).<Confidence q={q} /></p>
          <div className="actions"><button className="primary" autoFocus onClick={() => onDone(got ? 1 : 0)}>Next question</button></div>
        </>
      )}
    </>
  );
}

function RecallStep({ ds, q, onDone }: { ds: Dataset; q: Extract<Question, { kind: 'recall' }>; onDone: (points: number) => void }) {
  const [shown, setShown] = useState(false);
  return (
    <>
      <p className="prompt">{q.prompt}</p>
      {!shown ? (
        <>
          <p className="hint">Say or jot your answer, then compare. You grade this one yourself.</p>
          <div className="actions"><button className="primary" autoFocus onClick={() => setShown(true)}>Show answer</button></div>
        </>
      ) : (
        <>
          <p><LinkedText ds={ds} text={q.answer} /><Confidence q={q} /></p>
          <div className="actions">
            <button className="primary" onClick={() => onDone(1)}>I had it</button>
            <button onClick={() => onDone(0.5)}>Partly</button>
            <button onClick={() => onDone(0)}>I didn't</button>
          </div>
        </>
      )}
    </>
  );
}

/** "Show all on the model": every answer that can be drawn, in green. Names in the list show one at a time. */
function ShowAll({ ds, facts }: { ds: Dataset; facts: Fact[] }) {
  const related = useStore((s) => s.related);
  const where = facts.map((f) => onModel(ds, f.node.id)).filter((w): w is NonNullable<typeof w> => !!w);
  const nodes = [...new Set(where.map((w) => w.node))];
  const missing = facts.length - where.length;
  if (!nodes.length) return <p className="hint">None of these are on the model yet.</p>;
  const viaBone = where.some((w) => w.via);
  return (
    <div className="showall">
      <div className="actions">
        <button onClick={() => showOnModel(ds, nodes)}>Show {nodes.length > 1 ? `all ${nodes.length}` : 'it'} on the model</button>
        {related.length > 0 && <button onClick={clearShown}>Back to the structure</button>}
      </div>
      <p className="hint">Shown in green. Click a name to show just that one.{viaBone ? ' Openings and other bone features have no model of their own yet, so the bone they are on is shown instead.' : ''}{missing ? ` ${missing} ${missing === 1 ? 'isn\'t' : 'aren\'t'} on the model at all.` : ''}</p>
    </div>
  );
}

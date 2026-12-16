// Identify mode: a structure is highlighted, you type its name, then answer
// follow-up questions built from the dataset (systems, innervation, foramina, ...).
import { useEffect, useMemo, useState } from 'react';
import type { Dataset, GraphNode } from './data';
import { useStore } from './store';
import { pickNext, quizPool, type ConfidenceFilter } from './quiz';
import { buildQuestions, checkName, gradeListQuestion, listPoints, parseCnNumber, type Fact, type GradedList, type Question } from './identify';
import type { Match } from './answers';
import { Badge, NodeInfo } from './App';

export function Identify({ ds }: { ds: Dataset }) {
  const identify = useStore((s) => s.identify);
  const filter = useStore((s) => s.filter);
  const pool = useMemo(() => quizPool(ds, filter), [ds, filter]);
  const target = identify.target ? ds.nodes.get(identify.target) ?? null : null;

  const next = () => {
    const st = useStore.getState();
    const n = pickNext(pool, st.identify.recent);
    if (!n) return;
    const ids = ds.meshesByNode.get(n.id)!;
    st.set({ hiddenMeshes: st.hiddenMeshes.filter((m) => !ids.includes(m)), isolated: null, selectedNode: null, selectedMesh: null });
    st.setIdentify({ target: n.id, recent: [...st.identify.recent, n.id].slice(-10) });
    useStore.setState((s) => ({ focusToken: s.focusToken + 1 }));
  };
  useEffect(() => {
    if (!useStore.getState().identify.target) next();
    else useStore.setState((s) => ({ focusToken: s.focusToken + 1 }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const score = (points: number) => {
    const sc = useStore.getState().identify.score;
    useStore.getState().setIdentify({ score: { points: sc.points + points, max: sc.max + 1 } });
  };
  const { points, max } = identify.score;
  return (
    <div className="panel">
      <h2>Identify</h2>
      <div className="score">Score: {Math.round(points * 10) / 10} / {max}
        <button className="link" onClick={() => useStore.getState().setIdentify({ score: { points: 0, max: 0 } })}>reset</button>
      </div>
      {target ? <Round key={identify.recent.join('|')} ds={ds} target={target} filter={filter} onScore={score} onNext={next} />
        : <p>No structures match this filter.</p>}
      <label className="filter">Ask about facts with
        <select value={filter} onChange={(e) => useStore.getState().set({ filter: e.target.value as ConfidenceFilter })}>
          <option value="high">High confidence only</option>
          <option value="high+moderate">High and moderate</option>
          <option value="all">All, including contested</option>
        </select>
      </label>
      <p className="hint">{pool.length} structures in the pool. Answers accept synonyms, CN numbers (CN 12, XII) and small typos. Facts below the filter are never asked; they're shown after the answer, marked "not asked".</p>
    </div>
  );
}

function Round({ ds, target, filter, onScore, onNext }: { ds: Dataset; target: GraphNode; filter: ConfidenceFilter; onScore: (p: number) => void; onNext: () => void }) {
  const questions = useMemo(() => buildQuestions(ds, target, filter), [ds, target, filter]);
  const [named, setNamed] = useState(false);
  const [step, setStep] = useState(0); // index into questions once named
  const [finished, setFinished] = useState(false);
  const advance = (points: number) => {
    onScore(points);
    if (step + 1 < questions.length) setStep(step + 1); else setFinished(true);
  };
  return (
    <>
      {!named ? (
        <NameStep ds={ds} target={target} onDone={(p) => { onScore(p); setNamed(true); if (!questions.length) setFinished(true); }} />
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
        <button className={finished ? 'primary' : ''} onClick={onNext}>{named ? 'Next structure' : 'Skip'}</button>
      </div>
      {finished && <NodeInfo ds={ds} node={target} />}
    </>
  );
}

function NameStep({ ds, target, onDone }: { ds: Dataset; target: GraphNode; onDone: (points: number) => void }) {
  const [text, setText] = useState('');
  const [m, setM] = useState<Match | null>(null);
  const [tries, setTries] = useState(0);
  const check = () => {
    const r = checkName(ds, target, text);
    setM(r); setTries(tries + 1);
    if (r.kind === 'exact') setTimeout(() => onDone(tries === 0 ? 1 : 0.5), 0);
  };
  return (
    <>
      <p className="prompt">What is the highlighted structure?</p>
      <form onSubmit={(e) => { e.preventDefault(); check(); }}>
        <input autoFocus type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type its name, e.g. hypoglossal or CN XII" aria-label="Structure name" />
      </form>
      {m?.kind === 'close' && (
        <p>Did you mean <b>{m.node.name}</b>?{' '}
          <button className="link" onClick={() => onDone(tries === 1 ? 1 : 0.5)}>Yes</button>{' '}
          <button className="link" onClick={() => setM(null)}>No</button></p>
      )}
      {m?.kind === 'other' && <p className="bad">That's the name of the <b>{m.node.name}</b>, a different structure. Try again.</p>}
      {m?.kind === 'none' && <p className="bad">That doesn't match. Try again, or show the answer.</p>}
      <div className="actions">
        <button className="primary" disabled={!text.trim()} onClick={check}>Check</button>
        <button onClick={() => onDone(0)}>Show answer</button>
      </div>
      <p className="hint">The structure is drawn in blue, on top of whatever covers it, on both sides where there are two. Rotate to look at it.{tries > 1 ? ' A right answer after a miss scores half.' : ''}</p>
    </>
  );
}

function QuestionStep({ ds, q, onDone }: { ds: Dataset; q: Question; onDone: (points: number) => void }) {
  if (q.kind === 'list') return <ListStep ds={ds} q={q} onDone={onDone} />;
  if (q.kind === 'choice') return <ChoiceStep q={q} onDone={onDone} />;
  if (q.kind === 'number') return <NumberStep q={q} onDone={onDone} />;
  return <RecallStep q={q} onDone={onDone} />;
}

function FactRow({ f, mark }: { f: Fact; mark: string }) {
  return (
    <li>{mark} {f.node.name} <Badge c={f.edge.confidence} />
      {f.edge.confidence_note && <p className="note">{f.edge.confidence_note}</p>}</li>
  );
}

function ListStep({ ds, q, onDone }: { ds: Dataset; q: Extract<Question, { kind: 'list' }>; onDone: (points: number) => void }) {
  const [text, setText] = useState('');
  const [r, setR] = useState<GradedList | null>(null);
  const [accepted, setAccepted] = useState<string[]>([]); // close matches the learner confirmed
  const hitIds = new Set([...(r?.hits ?? []).map((n) => n.id), ...accepted]);
  const many = q.expected.length > 1;
  return (
    <>
      <p className="prompt">{q.prompt}</p>
      {!r ? (
        <>
          <textarea autoFocus rows={many ? 3 : 1} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim()) setR(gradeListQuestion(ds, q, text)); } }}
            placeholder={many ? 'Separate answers with commas' : 'Type your answer'} aria-label="Answer" />
          <div className="actions">
            <button className="primary" disabled={!text.trim()} onClick={() => setR(gradeListQuestion(ds, q, text))}>Check</button>
            <button onClick={() => setR(gradeListQuestion(ds, q, ''))}>Show answer</button>
          </div>
        </>
      ) : (
        <>
          {r.close.filter((c) => !accepted.includes(c.node.id)).map((c) => (
            <p key={c.typed}>"{c.typed}": did you mean <b>{c.node.name}</b>?{' '}
              <button className="link" onClick={() => setAccepted([...accepted, c.node.id])}>Yes</button></p>
          ))}
          <ul className="edges answers">
            {q.expected.map((f) => <FactRow key={f.node.id} f={f} mark={hitIds.has(f.node.id) ? '✓' : '○'} />)}
          </ul>
          {r.broader.map((b) => <p key={b.typed} className="muted">"{b.typed}" is true but broader: the {b.node.name} contains the answer.</p>)}
          {r.wrong.length > 0 && (
            <p className="bad">Not in the dataset for this: {r.wrong.map((w) => w.other ? w.other.name : `"${w.typed}"`).join(', ')}.</p>
          )}
          {q.extra.length > 0 && (
            <>
              <p className="muted">Also in the dataset, below your confidence filter (not asked):</p>
              <ul className="edges">{q.extra.map((f) => <FactRow key={f.node.id} f={f} mark="·" />)}</ul>
            </>
          )}
          <p className={hitIds.size === q.expected.length ? 'ok' : 'muted'}>{hitIds.size} of {q.expected.length} named.</p>
          <div className="actions">
            <button className="primary" autoFocus onClick={() => onDone(listPoints({ ...r, hits: q.expected.filter((f) => hitIds.has(f.node.id)).map((f) => f.node) }, q.expected.length))}>Next question</button>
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

function RecallStep({ q, onDone }: { q: Extract<Question, { kind: 'recall' }>; onDone: (points: number) => void }) {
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
          <p>{q.answer}<Confidence q={q} /></p>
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

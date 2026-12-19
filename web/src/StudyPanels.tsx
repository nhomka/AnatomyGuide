// Study topics, progress, the study clock and export/import of progress.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Dataset } from './data';
import { ReviewSection } from './Review';
import { MixupSection } from './Mixups';
import { savePlace, switchMode } from './nav';
import { useStore, type Mode } from './store';
import { useStudy } from './study';
import { PRESETS, applyPreset, restoreView } from './presets';
import { TOPICS, studySetName, studySetNodes, topicMeshes, topicNodes, type StudySet } from './topics';
import { dayKey, lastDays, masteryByNode, missedSince, startOfDay, streak, todayStats, topicStats, weakest, type Level, type Mastery, type TopicStats } from './progress';

const IDLE_MS = 2 * 60 * 1000; // no input for this long and the clock stops
const BREAK_AFTER = 25 * 60; // seconds of study before a break reminder
const BREAK_RESET_MS = 5 * 60 * 1000; // this long away counts as a break

/** Counts active study time: the page is visible and there was input in the last two minutes. */
export function useStudyClock(): { breakDue: boolean; dismissBreak: () => void; pending: number } {
  const lastInput = useRef(Date.now());
  const pending = useRef(0);
  const sinceBreak = useRef(0);
  const [breakDue, setBreakDue] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    const mark = () => {
      const now = Date.now();
      if (now - lastInput.current > BREAK_RESET_MS) sinceBreak.current = 0;
      lastInput.current = now;
    };
    let lastMove = 0;
    const move = () => { const now = Date.now(); if (now - lastMove > 5000) { lastMove = now; mark(); } };
    const flush = () => { if (pending.current) { useStudy.getState().addSeconds(pending.current); pending.current = 0; tick((x) => x + 1); } };
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || Date.now() - lastInput.current > IDLE_MS) return;
      pending.current++;
      sinceBreak.current++;
      if (pending.current >= 15) flush();
      if (sinceBreak.current >= BREAK_AFTER && useStudy.getState().settings.breakReminder) setBreakDue(true);
    }, 1000);
    const vis = () => { if (document.visibilityState !== 'visible') flush(); };
    const evs = ['pointerdown', 'keydown', 'wheel'] as const;
    for (const e of evs) window.addEventListener(e, mark, { passive: true });
    window.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('pagehide', flush);
    return () => {
      flush();
      window.clearInterval(timer);
      for (const e of evs) window.removeEventListener(e, mark);
      window.removeEventListener('pointermove', move);
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('pagehide', flush);
    };
  }, []);
  return { breakDue, dismissBreak: () => { sinceBreak.current = 0; setBreakDue(false); }, pending: pending.current };
}

const minutes = (s: number) => Math.floor(s / 60);

/** "Today 12 / 30 min" in the header; opens the progress panel. */
export function TodayChip() {
  const secs = useStudy((s) => s.studySeconds[dayKey(Date.now())] ?? 0);
  const goal = useStudy((s) => s.settings.goalMinutes);
  const pct = Math.min(1, secs / (goal * 60));
  return (
    <button className="today" title="Active study time today. It pauses when you are idle for two minutes." onClick={() => switchMode('progress')}>
      <span className="ring" style={{ background: `conic-gradient(var(--ok) ${pct * 360}deg, var(--line) 0)` }} />
      Today {minutes(secs)} / {goal} min
    </button>
  );
}

export function BreakBanner({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div className="breakbanner" role="status">
      25 minutes of study. Time for a five minute break: look away from the screen and stand up.
      <button className="link" onClick={onDismiss}>Done</button>
    </div>
  );
}

/** Picks a study set, switches to a quiz mode and frames it. */
export function startStudy(ds: Dataset, set: StudySet, mode?: Mode) {
  const st = useStore.getState();
  if (mode && mode !== st.mode) savePlace();
  st.set({ studySet: set, ...(mode ? { mode } : {}) });
  st.setQuiz({ target: null, verdict: null, revealed: false });
  st.setIdentify({ target: null });
  if (set?.kind === 'topic') {
    const t = TOPICS.find((x) => x.id === set.id)!;
    const p = PRESETS.find((x) => x.id === t.view);
    if (p) applyPreset(ds, p, topicMeshes(ds, topicNodes(ds, t)).filter((m) => !m.endsWith('.r')));
  }
}

export function useMastery(): Map<string, Mastery> {
  const log = useStudy((s) => s.log);
  return useMemo(() => masteryByNode(log), [log]);
}

/** Left panel: the topic to study. Questions in Find and Identify come from it. */
export function TopicPanel({ ds }: { ds: Dataset }) {
  const studySet = useStore((s) => s.studySet);
  const mastery = useMastery();
  const nodes = useMemo(() => studySetNodes(ds, studySet), [ds, studySet]);
  const stats = nodes ? topicStats([...nodes], mastery) : null;
  return (
    <div className="panel">
      <h2>Study topic</h2>
      <select value={studySet?.kind === 'topic' ? studySet.id : studySet?.kind === 'drill' ? '_drill' : ''}
        onChange={(e) => startStudy(ds, e.target.value ? { kind: 'topic', id: e.target.value } : null)}>
        <option value="">All structures</option>
        {studySet?.kind === 'drill' && <option value="_drill" disabled>{studySet.name}</option>}
        {TOPICS.map((t) => <option key={t.id} value={t.id}>{t.name} ({topicNodes(ds, t).length})</option>)}
      </select>
      {stats ? (
        <>
          <StatBar s={stats} />
          {studySet?.kind === 'topic' && <button className="link" onClick={() => restoreView(ds)}>Reset to this topic's view</button>}
          <p className="hint">Find the structure and Identify ask only from {studySet?.kind === 'drill' ? 'this list' : 'this topic'} ({stats.total} structures). Choosing a topic also sets up its view.</p>
        </>
      ) : <p className="hint">Questions come from every structure on the model. Choose a topic to focus, and the model is set up for it.</p>}
    </div>
  );
}

const LEVEL_LABEL: Record<Level, string> = { strong: 'Strong', shaky: 'Shaky', weak: 'Weak', unseen: 'Not asked yet' };

function StatBar({ s }: { s: TopicStats }) {
  const w = (n: number) => `${(n / Math.max(1, s.total)) * 100}%`;
  return (
    <div className="statbar" title={`${s.strong} strong, ${s.shaky} shaky, ${s.weak} weak, ${s.total - s.seen} not asked yet`}>
      <div className="bar"><span className="strong" style={{ width: w(s.strong) }} /><span className="shaky" style={{ width: w(s.shaky) }} /><span className="weak" style={{ width: w(s.weak) }} /></div>
      <span className="muted">{s.seen} of {s.total} seen{s.avg != null ? ` · ${Math.round(s.avg * 100)}% recent` : ''}</span>
    </div>
  );
}

function LevelChip({ l }: { l: Level }) {
  return <span className={`lvl ${l}`}>{LEVEL_LABEL[l]}</span>;
}

/** Right panel in Progress mode. */
export function ProgressPanel({ ds }: { ds: Dataset }) {
  const log = useStudy((s) => s.log);
  const seconds = useStudy((s) => s.studySeconds);
  const settings = useStudy((s) => s.settings);
  const storage = useStudy((s) => s.storage);
  const masteryMap = useStore((s) => s.masteryMap);
  const studySet = useStore((s) => s.studySet);
  const mastery = useMastery();
  const now = Date.now();
  const today = todayStats(log, now);
  const days = lastDays(now, 14);
  const maxDay = Math.max(settings.goalMinutes * 60, ...days.map((d) => seconds[d] ?? 0));
  const [range, setRange] = useState<'today' | 'week'>('today');
  const missed = useMemo(() => missedSince(log, range === 'today' ? startOfDay(now) : now - 7 * 864e5), [log, range]); // eslint-disable-line react-hooks/exhaustive-deps
  const scope = useMemo(() => [...(studySetNodes(ds, studySet) ?? new Set(ds.meshesByNode.keys()))], [ds, studySet]);
  const weak = weakest(scope, mastery, 10);
  const name = (id: string) => ds.nodes.get(id)?.name ?? id;
  const drill = (label: string, ids: string[], mode: Mode) => startStudy(ds, { kind: 'drill', name: label, ids }, mode);

  return (
    <div className="panel progress">
      <h2>Progress</h2>
      <section>
        <h3>Today</h3>
        <p><b>{minutes(seconds[dayKey(now)] ?? 0)}</b> of {settings.goalMinutes} minutes · <b>{today.count}</b> answers{today.avg != null ? `, ${Math.round(today.avg * 100)}% right` : ''} · streak <b>{streak(seconds, settings.goalMinutes, now)}</b> {streak(seconds, settings.goalMinutes, now) === 1 ? 'day' : 'days'}</p>
        <div className="days" aria-label="Study minutes, last 14 days">
          {days.map((d) => {
            const s = seconds[d] ?? 0;
            return <div key={d} className={`day ${s >= settings.goalMinutes * 60 ? 'met' : ''}`} title={`${d}: ${minutes(s)} min`}><span style={{ height: `${(s / maxDay) * 100}%` }} /></div>;
          })}
        </div>
        <p className="hint">Last 14 days. The clock counts only while the page is open and you've used it in the last two minutes.</p>
        <div className="settings">
          <label>Daily goal <input type="number" min={5} max={480} step={5} value={settings.goalMinutes}
            onChange={(e) => useStudy.getState().setSettings({ goalMinutes: Math.max(5, Number(e.target.value) || 30) })} /> min</label>
          <label><input type="checkbox" checked={settings.breakReminder} onChange={(e) => useStudy.getState().setSettings({ breakReminder: e.target.checked })} /> Remind me to take a break every 25 minutes</label>
        </div>
      </section>

      <ReviewSection ds={ds} />

      <section>
        <h3>Mastery map</h3>
        <label><input type="checkbox" checked={masteryMap} onChange={(e) => useStore.getState().set({ masteryMap: e.target.checked })} /> Colour the model by how well I know each structure</label>
        <p className="legend"><LevelChip l="strong" /> <LevelChip l="shaky" /> <LevelChip l="weak" /> <LevelChip l="unseen" /></p>
        <p className="hint">Mastery is your last {3} answers about a structure, from both quiz modes: 80% or more is strong, 50% or more shaky. Shown in Explore and here, not while you're being quizzed.</p>
      </section>

      <section>
        <h3>Topics</h3>
        <table className="topics">
          <tbody>
            {TOPICS.map((t) => {
              const ids = topicNodes(ds, t);
              const s = topicStats(ids, mastery);
              return (
                <tr key={t.id} className={studySet?.kind === 'topic' && studySet.id === t.id ? 'on' : ''}>
                  <td><button className="link" onClick={() => startStudy(ds, { kind: 'topic', id: t.id })}>{t.name}</button></td>
                  <td><StatBar s={s} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section>
        <h3>Weakest in {studySetName(studySet).toLowerCase()}</h3>
        {weak.length ? (
          <>
            <ul className="weak">{weak.map((id) => <li key={id}>{name(id)} <LevelChip l={mastery.get(id)!.level} /> <span className="muted">{Math.round(mastery.get(id)!.avg * 100)}%</span></li>)}</ul>
            <div className="actions">
              <button onClick={() => drill(`Weakest in ${studySetName(studySet).toLowerCase()}`, weak, 'quiz')}>Drill in Find</button>
              <button onClick={() => drill(`Weakest in ${studySetName(studySet).toLowerCase()}`, weak, 'identify')}>Drill in Identify</button>
            </div>
          </>
        ) : <p className="muted">Nothing weak yet. Answer a few questions and the structures you miss show up here.</p>}
      </section>

      <MixupSection ds={ds} />

      <section>
        <h3>Missed <select value={range} onChange={(e) => setRange(e.target.value as 'today' | 'week')}><option value="today">today</option><option value="week">in the last 7 days</option></select></h3>
        {missed.length ? (
          <>
            <ul className="weak">{missed.slice(0, 30).map((id) => <li key={id}>{name(id)}{mastery.get(id) && <> <LevelChip l={mastery.get(id)!.level} /></>}</li>)}</ul>
            {missed.length > 30 && <p className="muted">and {missed.length - 30} more</p>}
            <div className="actions">
              <button onClick={() => drill(`Missed ${range === 'today' ? 'today' : 'this week'}`, missed, 'quiz')}>Redo in Find</button>
              <button onClick={() => drill(`Missed ${range === 'today' ? 'today' : 'this week'}`, missed, 'identify')}>Redo in Identify</button>
            </div>
          </>
        ) : <p className="muted">No misses {range === 'today' ? 'today' : 'this week'}.</p>}
      </section>

      <DataSection storage={storage} count={log.length} />
    </div>
  );
}

function DataSection({ storage, count }: { storage: string; count: number }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const exportIt = () => {
    const blob = new Blob([JSON.stringify(useStudy.getState().exportFile())], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `anatomyguide-progress-${dayKey(Date.now())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const importIt = async (f: File) => {
    try { const { added } = await useStudy.getState().importFile(await f.text()); setMsg(`Imported ${added} new answers; study time merged.`); }
    catch (e) { setMsg((e as Error).message); }
  };
  return (
    <section>
      <h3>Your data</h3>
      <p className="hint">{count} answers saved in this browser ({storage}). Nothing is sent anywhere. Export a file to keep a backup or to move to another computer; importing merges, it never overwrites.</p>
      <div className="actions">
        <button onClick={exportIt}>Export progress</button>
        <button onClick={() => file.current?.click()}>Import progress</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importIt(f); e.target.value = ''; }} />
        {!confirm ? <button onClick={() => setConfirm(true)} disabled={!count}>Clear…</button>
          : <button className="danger" onClick={async () => { await useStudy.getState().clearAll(); setConfirm(false); setMsg('All progress cleared.'); }}>Really clear all progress</button>}
      </div>
      {msg && <p className="muted">{msg}</p>}
    </section>
  );
}

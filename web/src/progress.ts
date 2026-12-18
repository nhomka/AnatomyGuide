// Study progress: the answer log and what is worked out from it (mastery, weak spots,
// misses, study time). Pure logic, kept free of React and storage so it can be unit tested.

/** One graded answer. Saved in this browser; exported and imported as JSON. */
export interface Answer {
  t: number; // when it was answered (ms since epoch)
  node: string; // the structure asked about
  kind: 'find' | 'name' | 'fact'; // Find the structure, Identify's name step, or an Identify follow-up
  q?: string; // follow-up question id, e.g. "innervated_by:out"
  score: number; // 0 to 1; partial credit allowed
  wrong?: string; // what was clicked or named instead: a node id, or a mesh id outside the dataset
  ms?: number; // time from question to answer
}

export type Level = 'unseen' | 'weak' | 'shaky' | 'strong';

export const MASTERY_COLOR: Record<Level, string> = { strong: '#2fbf71', shaky: '#f0b429', weak: '#ff5a5a', unseen: '#8a919c' };

/** How many of the latest answers about a structure its mastery averages. */
export const WINDOW = 3;

export interface Mastery { level: Level; avg: number; n: number; last: number }

export function levelOf(avg: number): Level {
  return avg >= 0.8 ? 'strong' : avg >= 0.5 ? 'shaky' : 'weak';
}

/** Mastery per structure: the average of its latest few answers, any kind. */
export function masteryByNode(log: Answer[]): Map<string, Mastery> {
  const by = new Map<string, Answer[]>();
  for (const a of log) by.set(a.node, [...(by.get(a.node) ?? []), a]);
  const out = new Map<string, Mastery>();
  for (const [node, as] of by) {
    const recent = [...as].sort((a, b) => a.t - b.t).slice(-WINDOW);
    const avg = recent.reduce((s, a) => s + a.score, 0) / recent.length;
    out.set(node, { level: levelOf(avg), avg, n: as.length, last: recent[recent.length - 1].t });
  }
  return out;
}

export interface TopicStats { total: number; seen: number; strong: number; shaky: number; weak: number; avg: number | null }

/** Coverage and mastery for a set of structures. avg is over the structures seen. */
export function topicStats(nodes: string[], mastery: Map<string, Mastery>): TopicStats {
  const s: TopicStats = { total: nodes.length, seen: 0, strong: 0, shaky: 0, weak: 0, avg: null };
  let sum = 0;
  for (const n of nodes) {
    const m = mastery.get(n);
    if (!m) continue;
    s.seen++; sum += m.avg; s[m.level as 'strong' | 'shaky' | 'weak']++;
  }
  if (s.seen) s.avg = sum / s.seen;
  return s;
}

/** The weakest structures seen, lowest mastery first; ties go to the one missed most recently. */
export function weakest(nodes: string[], mastery: Map<string, Mastery>, limit = 10): string[] {
  return nodes.filter((n) => mastery.has(n) && mastery.get(n)!.level !== 'strong')
    .sort((a, b) => mastery.get(a)!.avg - mastery.get(b)!.avg || mastery.get(b)!.last - mastery.get(a)!.last)
    .slice(0, limit);
}

/** Structures with any answer short of full marks since `since`, most recent miss first. */
export function missedSince(log: Answer[], since: number): string[] {
  const last = new Map<string, number>();
  for (const a of log) if (a.t >= since && a.score < 1) last.set(a.node, Math.max(last.get(a.node) ?? 0, a.t));
  return [...last].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

/** Local calendar day, "2026-12-18". */
export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function startOfDay(t: number): number {
  const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime();
}

/** The last `days` calendar days, oldest first, ending today. */
export function lastDays(now: number, days: number): string[] {
  const out: string[] = [];
  const d = new Date(now); d.setHours(12, 0, 0, 0);
  for (let i = days - 1; i >= 0; i--) { const x = new Date(d); x.setDate(d.getDate() - i); out.push(dayKey(x.getTime())); }
  return out;
}

/** Days in a row that met the goal, counting back from today; today still counts if it isn't met yet. */
export function streak(seconds: Record<string, number>, goalMinutes: number, now: number): number {
  const goal = goalMinutes * 60;
  const days = lastDays(now, 400).reverse();
  let n = 0;
  for (let i = 0; i < days.length; i++) {
    if ((seconds[days[i]] ?? 0) >= goal) n++;
    else if (i > 0) break; // today not yet met doesn't break the streak
  }
  return n;
}

/** Answers today: how many and how well. */
export function todayStats(log: Answer[], now: number): { count: number; avg: number | null } {
  const from = startOfDay(now);
  const today = log.filter((a) => a.t >= from);
  return { count: today.length, avg: today.length ? today.reduce((s, a) => s + a.score, 0) / today.length : null };
}

/** Same answer twice (from importing the same file again) is kept once. */
export const answerKey = (a: Answer) => `${a.t}|${a.node}|${a.kind}|${a.q ?? ''}`;

export function mergeAnswers(old: Answer[], add: Answer[]): Answer[] {
  const seen = new Set(old.map(answerKey));
  const out = [...old];
  for (const a of add) if (isAnswer(a) && !seen.has(answerKey(a))) { seen.add(answerKey(a)); out.push(a); }
  return out.sort((a, b) => a.t - b.t);
}

export function isAnswer(a: unknown): a is Answer {
  const x = a as Answer;
  return !!x && typeof x.t === 'number' && typeof x.node === 'string' && ['find', 'name', 'fact'].includes(x.kind)
    && typeof x.score === 'number' && x.score >= 0 && x.score <= 1;
}

/** The export file. Study time merges by taking the larger total for each day. */
export interface ProgressFile { format: 'anatomyguide-progress'; version: 1; exported: string; answers: Answer[]; studySeconds: Record<string, number> }

export function mergeSeconds(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) if (typeof v === 'number' && /^\d{4}-\d{2}-\d{2}$/.test(k)) out[k] = Math.max(out[k] ?? 0, v);
  return out;
}

export function parseProgressFile(text: string): ProgressFile {
  const j = JSON.parse(text);
  if (j?.format !== 'anatomyguide-progress') throw new Error('This is not an AnatomyGuide progress file.');
  if (j.version !== 1) throw new Error(`Progress file version ${j.version} is not supported.`);
  return { ...j, answers: (j.answers ?? []).filter(isAnswer), studySeconds: j.studySeconds ?? {} };
}

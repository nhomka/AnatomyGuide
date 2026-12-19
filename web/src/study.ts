// Study progress kept in this browser: the answer log (IndexedDB, falling back to
// localStorage), study time per day and study settings (localStorage).
import { create } from 'zustand';
import { dayKey, mergeAnswers, mergeSeconds, parseProgressFile, type Answer, type ProgressFile } from './progress';

const DB = 'anatomyguide';
const STORE = 'answers';
const LS_ANSWERS = 'ag-answers-v1'; // only used where IndexedDB isn't available
const LS_TIME = 'ag-study-seconds-v1';
const LS_SETTINGS = 'ag-study-settings-v1';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no IndexedDB')); return; }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { autoIncrement: true }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Where answers are saved. IndexedDB holds years of answers; localStorage is the fallback. */
interface Backend { load(): Promise<Answer[]>; add(a: Answer[]): Promise<void>; clear(): Promise<void>; name: string }

const lsBackend: Backend = {
  name: 'localStorage',
  async load() { try { return JSON.parse(localStorage.getItem(LS_ANSWERS) ?? '[]'); } catch { return []; } },
  async add(a) { const all = [...(await this.load()), ...a]; localStorage.setItem(LS_ANSWERS, JSON.stringify(all)); },
  async clear() { localStorage.removeItem(LS_ANSWERS); },
};

function idbBackend(db: IDBDatabase): Backend {
  const tx = (mode: IDBTransactionMode) => db.transaction(STORE, mode).objectStore(STORE);
  const done = (r: IDBRequest | IDBTransaction) => new Promise<void>((res, rej) => {
    if (r instanceof IDBTransaction) { r.oncomplete = () => res(); r.onerror = () => rej(r.error); } else { r.onsuccess = () => res(); r.onerror = () => rej(r.error); }
  });
  return {
    name: 'IndexedDB',
    load: () => new Promise((res, rej) => { const r = tx('readonly').getAll(); r.onsuccess = () => res(r.result as Answer[]); r.onerror = () => rej(r.error); }),
    async add(a) { const t = db.transaction(STORE, 'readwrite'); for (const x of a) t.objectStore(STORE).add(x); await done(t); },
    async clear() { await done(tx('readwrite').clear()); },
  };
}

let backend: Backend = lsBackend;

export interface StudySettings {
  goalMinutes: number; breakReminder: boolean; newPerDay: number;
  areas: string[]; // topic ids the daily review asks from; empty = everything
  reviewOutside: boolean; // also ask cards that come due outside those areas
}
const DEFAULT_SETTINGS: StudySettings = { goalMinutes: 30, breakReminder: false, newPerDay: 10, areas: [], reviewOutside: false };
const readLS = <T,>(key: string, fallback: T): T => { try { const v = localStorage.getItem(key); return v ? { ...fallback, ...JSON.parse(v) } : fallback; } catch { return fallback; } };
const writeLS = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage may be unavailable */ } };

interface StudyState {
  loaded: boolean;
  storage: string; // where answers are saved, shown in the progress panel
  log: Answer[];
  studySeconds: Record<string, number>; // active study time per local day
  settings: StudySettings;
  record: (a: Omit<Answer, 't'> & { t?: number }) => void;
  addSeconds: (s: number, now?: number) => void;
  setSettings: (p: Partial<StudySettings>) => void;
  exportFile: () => ProgressFile;
  importFile: (text: string) => Promise<{ added: number }>;
  clearAll: () => Promise<void>;
}

export const useStudy = create<StudyState>((set, get) => ({
  loaded: false,
  storage: 'localStorage',
  log: [],
  studySeconds: readLS<Record<string, number>>(LS_TIME, {}),
  settings: readLS(LS_SETTINGS, DEFAULT_SETTINGS),
  record: (a) => {
    const ans: Answer = { ...a, t: a.t ?? Date.now(), score: Math.max(0, Math.min(1, Math.round(a.score * 100) / 100)) };
    set({ log: [...get().log, ans] });
    backend.add([ans]).catch(() => { /* kept in memory for this visit */ });
  },
  addSeconds: (s, now = Date.now()) => {
    const k = dayKey(now);
    const studySeconds = { ...get().studySeconds, [k]: (get().studySeconds[k] ?? 0) + s };
    set({ studySeconds });
    writeLS(LS_TIME, studySeconds);
  },
  setSettings: (p) => { const settings = { ...get().settings, ...p }; set({ settings }); writeLS(LS_SETTINGS, settings); },
  exportFile: () => ({ format: 'anatomyguide-progress', version: 1, exported: new Date().toISOString(), answers: get().log, studySeconds: get().studySeconds }),
  importFile: async (text) => {
    const f = parseProgressFile(text);
    const merged = mergeAnswers(get().log, f.answers);
    const added = merged.length - get().log.length;
    const known = new Set(get().log.map((a) => `${a.t}|${a.node}|${a.kind}|${a.q ?? ''}`));
    await backend.add(merged.filter((a) => !known.has(`${a.t}|${a.node}|${a.kind}|${a.q ?? ''}`)));
    const studySeconds = mergeSeconds(get().studySeconds, f.studySeconds);
    writeLS(LS_TIME, studySeconds);
    set({ log: merged, studySeconds });
    return { added };
  },
  clearAll: async () => {
    await backend.clear();
    writeLS(LS_TIME, {});
    set({ log: [], studySeconds: {} });
  },
}));

/** Loads saved answers. Call once at startup. */
export async function loadStudy() {
  try { backend = idbBackend(await openDb()); } catch { backend = lsBackend; }
  let log: Answer[] = [];
  try { log = await backend.load(); } catch { backend = lsBackend; log = await backend.load(); }
  useStudy.setState({ loaded: true, storage: backend.name, log: mergeAnswers([], log) });
}

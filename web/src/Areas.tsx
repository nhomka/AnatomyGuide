// The study areas as a tree: regions, then areas, then topics. Used to choose what the daily
// review asks from (with checkboxes) and to list topics with how well each is known.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Dataset } from './data';
import { topicStats } from './progress';
import { StatBar, useMastery } from './StudyPanels';
import { areaNodes, liveAreas, topicById, topicNodes, topicsUnder, type Area } from './topics';

interface Props {
  ds: Dataset;
  chosen?: string[]; // checkboxes when set: the chosen topic ids
  onChoose?: (ids: string[]) => void;
  onOpen?: (topicId: string) => void; // topic names are links when set
  current?: string | null; // the topic being studied, marked
}

export function AreaTree({ ds, chosen, onChoose, onOpen, current }: Props) {
  const tree = useMemo(() => liveAreas(ds), [ds]);
  const [open, setOpen] = useState<Set<string>>(() => {
    const s = new Set<string>(['head-neck']);
    const want = new Set([...(chosen ?? []), ...(current ? [current] : [])]);
    const walk = (a: Area | string, path: string[]) => {
      if (typeof a === 'string') { if (want.has(a)) path.forEach((p) => s.add(p)); return; }
      a.children.forEach((c) => walk(c, [...path, a.id]));
    };
    tree.forEach((a) => walk(a, []));
    return s;
  });
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <ul className="areatree">
      {tree.map((a) => <AreaRow key={typeof a === 'string' ? a : a.id} a={a} depth={0} open={open} toggle={toggle} {...{ ds, chosen, onChoose, onOpen, current }} />)}
    </ul>
  );
}

function AreaRow({ a, depth, open, toggle, ds, chosen, onChoose, onOpen, current }: Props & { a: Area | string; depth: number; open: Set<string>; toggle: (id: string) => void }) {
  const mastery = useMastery();
  const ids = topicsUnder(a);
  const nodes = useMemo(() => [...(areaNodes(ds, ids) ?? [])], [ds, ids.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const stats = topicStats(nodes, mastery);
  const set = chosen ? new Set(chosen) : null;
  const on = set ? ids.filter((t) => set.has(t)).length : 0;
  const isTopic = typeof a === 'string';
  const name = isTopic ? (topicById(a)!.short ?? topicById(a)!.name) : a.name;
  const pick = (checked: boolean) => {
    if (!set || !onChoose) return;
    for (const t of ids) { if (checked) set.add(t); else set.delete(t); }
    onChoose([...set]);
  };
  const expanded = !isTopic && open.has(a.id);
  return (
    <li className={isTopic && current === a ? 'on' : ''}>
      <div className="arearow" style={{ paddingLeft: depth * 14 }}>
        {isTopic ? <span className="caret" /> : <button className="caret" aria-expanded={expanded} aria-label={expanded ? `Collapse ${name}` : `Expand ${name}`} onClick={() => toggle(a.id)}>{expanded ? '▾' : '▸'}</button>}
        {set && <TriBox checked={on === ids.length} mixed={on > 0 && on < ids.length} onChange={pick} label={name} />}
        {isTopic && onOpen ? <button className="link name" onClick={() => onOpen(a)}>{name}</button>
          : <span className={`name ${isTopic ? '' : 'area'}`} onClick={isTopic ? () => pick(!(on === 1)) : () => toggle(a.id)}>{name}</span>}
        <StatBar s={stats} compact />
      </div>
      {expanded && (
        <ul>
          {(a as Area).children.map((c) => <AreaRow key={typeof c === 'string' ? c : c.id} a={c} depth={depth + 1} open={open} toggle={toggle} {...{ ds, chosen, onChoose, onOpen, current }} />)}
        </ul>
      )}
    </li>
  );
}

function TriBox({ checked, mixed, onChange, label }: { checked: boolean; mixed: boolean; onChange: (v: boolean) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = mixed; }, [mixed]);
  return <input ref={ref} type="checkbox" aria-label={label} checked={checked} onChange={() => onChange(!checked)} />;
}

/** How many structures the chosen topics hold. */
export function areaCount(ds: Dataset, ids: string[]): number {
  return areaNodes(ds, ids)?.size ?? 0;
}

/** The topic menu, grouped by region. */
export function TopicOptions({ ds }: { ds: Dataset }) {
  const tree = useMemo(() => liveAreas(ds), [ds]);
  return (
    <>
      {tree.map((a) => typeof a === 'string' ? null : (
        <optgroup key={a.id} label={a.name}>
          {topicsUnder(a).map((id) => { const t = topicById(id)!; return <option key={id} value={id}>{t.name} ({topicNodes(ds, t).length})</option>; })}
        </optgroup>
      ))}
    </>
  );
}

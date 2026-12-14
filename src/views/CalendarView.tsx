import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { isOpen } from '../logic';
import { Chip, Section, Empty } from '../ui';
import { weekStart, DAY, sod, ymd, fmtD, fmtT, WD } from '../util';
import * as db from '../db';

type It = { key: string; ts: number; title: string; kind: 'ev' | 'task'; id: string; sub: string; muted?: boolean; late?: boolean };

export default function CalendarView() {
  const { tasks, events, now, openTask, openEvent, refresh, toast } = useStore();
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [cur, setCur] = useState(sod(now)); const [sel, setSel] = useState(sod(now));
  const items = useMemo(() => {
    const m = new Map<string, It[]>();
    const add = (ts: number, it: It) => { const k = ymd(ts); const a = m.get(k) || []; a.push(it); m.set(k, a); };
    for (const e of events) if (e.state === 'active') add(e.start, { key: 'e' + e.id, ts: e.start, title: e.title, kind: 'ev', id: e.id, sub: e.allDay ? '終日' : fmtT(e.start) });
    for (const t of tasks) if (t.state === 'active' && t.due && t.kind !== 'decision') add(t.due, { key: 't' + t.id, ts: t.due, title: t.title, kind: 'task', id: t.id, sub: (t.dueHasTime ? fmtT(t.due) + ' ' : '') + '期限', muted: t.status === 'done', late: isOpen(t) && t.due < now });
    for (const a of m.values()) a.sort((x, y) => x.ts - y.ts);
    return m;
  }, [tasks, events, now]);
  const cand = events.filter(e => e.state === 'candidate').sort((a, b) => a.start - b.start);
  const d0 = new Date(cur);
  const first = new Date(d0.getFullYear(), d0.getMonth(), 1).getTime();
  const gridStart = weekStart(first);
  const days = mode === 'month' ? Array.from({ length: 42 }, (_, i) => gridStart + i * DAY) : Array.from({ length: 7 }, (_, i) => weekStart(cur) + i * DAY);
  const move = (n: number) => {
    const d = new Date(cur);
    if (mode === 'month') d.setMonth(d.getMonth() + n, 1); else d.setDate(d.getDate() + 7 * n);
    setCur(sod(d.getTime())); if (mode === 'month') setSel(sod(d.getTime()));
  };
  const title = mode === 'month' ? `${d0.getFullYear()}年${d0.getMonth() + 1}月` : `${fmtD(days[0])} 〜 ${fmtD(days[6])}`;
  const selItems = items.get(ymd(sel)) || [];
  const today = sod(now);
  const open = (i: It) => i.kind === 'ev' ? openEvent(i.id) : openTask(i.id);
  const approve = async (id: string, state: 'active' | 'rejected') => { const e = events.find(x => x.id === id)!; await db.put('events', { ...e, state }); await refresh(); toast(state === 'active' ? '承認しました' : '却下しました'); };

  return (<>
    {cand.length > 0 && (
      <Section title={`確認待ちの予定(${cand.length})`}>
        {cand.map(e => (
          <div key={e.id} className="line">
            <span className="grow" onClick={() => openEvent(e.id)} role="button" tabIndex={0}>{e.title}<div className="dim small">{fmtD(e.start)} {e.allDay ? '終日' : fmtT(e.start)} ・ AIの推測</div></span>
            <button className="btn gold sm" onClick={() => approve(e.id, 'active')} data-testid="ev-approve">承認</button>
            <button className="btn ghost sm" onClick={() => approve(e.id, 'rejected')}>却下</button>
          </div>
        ))}
      </Section>
    )}
    <div className="cal-bar">
      <button className="btn sm" onClick={() => move(-1)} aria-label="前へ" data-testid="cal-prev">◀</button>
      <b className="cal-title" data-testid="cal-title">{title}</b>
      <button className="btn sm" onClick={() => move(1)} aria-label="次へ" data-testid="cal-next">▶</button>
      <button className="btn sm" onClick={() => { setCur(today); setSel(today); }} data-testid="cal-today">今日</button>
      <span className="grow" />
      <Chip on={mode === 'month'} onClick={() => setMode('month')}>月</Chip><Chip on={mode === 'week'} onClick={() => setMode('week')}>週</Chip>
    </div>
    {mode === 'month' ? (
      <div className="cal" data-testid="cal-grid">
        {['月', '火', '水', '木', '金', '土', '日'].map(w => <div key={w} className="cal-w">{w}</div>)}
        {days.map(d => {
          const its = items.get(ymd(d)) || []; const dd = new Date(d); const out = dd.getMonth() !== d0.getMonth();
          return (
            <button key={d} className={`cal-c ${out ? 'out' : ''} ${d === today ? 'today' : ''} ${d === sel ? 'sel' : ''}`} onClick={() => setSel(d)} data-day={ymd(d)}>
              <span className="cal-n">{dd.getDate()}</span>
              {its.slice(0, 2).map(i => <span key={i.key} className={`chipx ${i.kind} ${i.late ? 'late' : ''} ${i.muted ? 'muted' : ''}`}>{i.title}</span>)}
              {its.length > 2 && <span className="more">+{its.length - 2}</span>}
            </button>
          );
        })}
      </div>
    ) : (
      <div className="week" data-testid="week-list">
        {days.map(d => {
          const its = items.get(ymd(d)) || [];
          return (
            <div key={d} className={`wk ${d === today ? 'today' : ''}`}>
              <div className="wk-h" onClick={() => setSel(d)}><b>{fmtD(d)}</b><button className="link" onClick={() => openEvent('new', d)}>＋予定</button></div>
              {its.length ? its.map(i => <div key={i.key} className={`line ${i.muted ? 'muted' : ''}`} onClick={() => open(i)} role="button" tabIndex={0}><span className={`dot ${i.kind}`} /><span className="grow">{i.title}</span><span className={`small ${i.late ? 'redt' : 'dim'}`}>{i.sub}</span></div>) : <div className="dim small pad">予定なし</div>}
            </div>
          );
        })}
      </div>
    )}
    {mode === 'month' && (
      <Section title={`${fmtD(sel)}`} right={<button className="btn gold sm" onClick={() => openEvent('new', sel)} data-testid="add-event">＋予定を追加</button>}>
        {selItems.length ? selItems.map(i => <div key={i.key} className={`line ${i.muted ? 'muted' : ''}`} onClick={() => open(i)} role="button" tabIndex={0}><span className={`dot ${i.kind}`} /><span className="grow">{i.title}</span><span className={`small ${i.late ? 'redt' : 'dim'}`}>{i.sub}</span></div>) : <Empty>予定・期限はありません</Empty>}
      </Section>
    )}
    <div className="dim small legend"><span className="dot ev" /> 予定・会議　<span className="dot task" /> タスクの期限　<span className="redt">赤</span>=期限超過</div>
  </>);
}
export { WD };

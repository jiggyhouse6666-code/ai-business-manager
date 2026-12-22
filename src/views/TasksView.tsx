import { useEffect, useMemo, useState } from 'react';
import type { Task, Msg, Pri } from '../types';
import { useStore } from '../store';
import { effectivePri, isOpen, isOverdue, sortTasks } from '../logic';
import { Chip, TaskRow, Empty } from '../ui';
import * as db from '../db';
import { fmtFull, clip } from '../util';

const FILTERS: [string, string][] = [['tome', '自分宛'], ['cand', '候補'], ['open', '未完了'], ['today', '今日'], ['overdue', '期限超過'], ['waiting_other', '相手待ち'], ['waiting_me', '確認待ち'], ['reply', '要返信'], ['mine', '自分'], ['delegated', '依頼'], ['decision', '決定事項'], ['done', '完了'], ['hold', '保留'], ['rejected', '却下'], ['all', 'すべて']];

export default function TasksView() {
  const { tasks, events, now, nav, refresh, toast, openTask, groups } = useStore();
  const [filter, setFilter] = useState(nav.opts?.filter || 'open');
  const [q, setQ] = useState(''); const [group, setGroup] = useState(''); const [pri, setPri] = useState<Pri | ''>('');
  const [msgs, setMsgs] = useState<Msg[] | null>(null); const [lim, setLim] = useState(100);
  useEffect(() => setLim(100), [filter, q, group, pri]);
  useEffect(() => { if (nav.opts?.filter) setFilter(nav.opts.filter); }, [nav.n]);

  const match = (t: Task) => countMatch(t, filter);
  const words = q.normalize('NFKC').split(/\s+/).filter(Boolean);
  const list = useMemo(() => {
    let r = tasks.filter(match);
    if (group) r = r.filter(t => t.group === group);
    if (pri) r = r.filter(t => effectivePri(t, now) === pri);
    if (words.length) r = r.filter(t => words.every(w => (t.title + (t.requester || '') + (t.owner || '') + (t.note || '') + t.group).includes(w)));
    return filter === 'cand' ? sortTasks(r, now) : filter === 'decision' ? [...r].sort((a, b) => (b.srcTs || 0) - (a.srcTs || 0)) : sortTasks(r, now);
  }, [tasks, filter, q, group, pri, now]);
  const count = (f: string) => tasks.filter(t => countMatch(t, f)).length;
  function countMatch(t: Task, f: string) {
    const act = t.state === 'active';
    if (f === 'tome') return !!t.toMe && t.state !== 'rejected' && t.status !== 'done' && (t.state === 'candidate' || isOpen(t));
    if (f === 'cand') return t.state === 'candidate';
    if (f === 'open') return act && isOpen(t);
    if (f === 'overdue') return act && isOverdue(t, now);
    if (f === 'today') return act && isOpen(t) && ['S', 'A'].includes(effectivePri(t, now));
    if (f === 'waiting_other' || f === 'waiting_me') return act && isOpen(t) && t.status === f;
    if (f === 'reply') return act && isOpen(t) && t.kind === 'reply';
    if (f === 'mine') return act && isOpen(t) && t.kind === 'mine';
    if (f === 'delegated') return act && isOpen(t) && (t.kind === 'delegated' || t.kind === 'check');
    if (f === 'decision') return act && t.kind === 'decision';
    if (f === 'done') return act && t.status === 'done' && t.kind !== 'decision';
    if (f === 'hold') return act && t.status === 'hold';
    if (f === 'rejected') return t.state === 'rejected';
    return act;
  }
  const setState = async (ts: Task[], state: Task['state'], msg: string) => {
    await db.putMany('tasks', ts.map(t => ({ ...t, state, updatedAt: Date.now() }))); await refresh(); toast(msg);
  };
  const candEv = events.filter(e => e.state === 'candidate').length;

  return (<>
    <div className="bar">
      <input className="search" placeholder="タスク・人・言葉で検索" value={q} onChange={e => { setQ(e.target.value); setMsgs(null); }} data-testid="task-search" />
      <button className="btn gold" onClick={() => openTask('new')} data-testid="add-task">＋追加</button>
    </div>
    <div className="chips" data-testid="filters">{FILTERS.map(([k, l]) => <Chip key={k} on={filter === k} onClick={() => setFilter(k)} n={k === 'cand' || k === 'open' || k === 'overdue' || k === 'today' ? count(k) : undefined}>{l}</Chip>)}</div>
    <div className="bar sub">
      <select value={group} onChange={e => setGroup(e.target.value)} aria-label="グループ"><option value="">すべてのグループ</option>{groups.map(g => <option key={g.group} value={g.group}>{g.group}</option>)}<option value="手入力">手入力</option></select>
      <select value={pri} onChange={e => setPri(e.target.value as Pri | '')} aria-label="優先順位"><option value="">優先順位: すべて</option>{(['S', 'A', 'B', 'C'] as Pri[]).map(p => <option key={p} value={p}>{p}</option>)}</select>
    </div>
    {filter === 'cand' && (
      <div className="card tight">
        <div className="small dim">AIが見つけた候補です。内容を確認して承認してください。(予定の候補: {candEv}件はカレンダーで確認)</div>
        <div className="btns">
          <button className="btn gold sm" disabled={!list.some(t => t.confidence >= 0.6)} onClick={() => setState(list.filter(t => t.confidence >= 0.6), 'active', '信頼度が高い候補を承認しました')} data-testid="approve-high">信頼度「高」をすべて承認</button>
          <button className="btn ghost sm" disabled={!list.some(t => t.confidence < 0.45)} onClick={() => setState(list.filter(t => t.confidence < 0.45), 'rejected', '信頼度が低い候補を却下しました')} data-testid="reject-low">信頼度「低」をすべて却下</button>
        </div>
      </div>
    )}
    <div className="list" data-testid="task-list">
      {list.length ? list.slice(0, lim).map(t => <TaskRow key={t.id} t={t} showGroup={!group} onApprove={() => setState([t], 'active', '承認しました')} onReject={() => setState([t], 'rejected', '却下しました')} />)
        : <Empty>{filter === 'cand' ? '確認待ちの候補はありません' : 'この条件のタスクはありません'}</Empty>}
      {list.length > lim && <button className="btn" onClick={() => setLim(lim + 100)} data-testid="more">さらに表示(残り{list.length - lim}件)</button>}
    </div>
    {words.length > 0 && (
      <div className="card tight">
        <button className="btn" onClick={async () => setMsgs(await db.searchMsgs(q))} data-testid="msg-search">LINEのメッセージも検索</button>
        {msgs && (msgs.length ? msgs.map(m => (
          <div key={m.id} className="bubble"><div className="bm"><b>{m.sender}</b><span>{fmtFull(m.ts)}・{m.group}</span></div><div className="bt">{clip(m.text, 200)}</div>
            <button className="link" onClick={() => openTask('new', { title: clip(m.text.split('\n').find(l => words.some(w => l.normalize('NFKC').includes(w))) || m.text.split('\n')[0], 60), evidence: [m.id], group: m.group, srcTs: m.ts })}>これをタスクにする</button></div>
        )) : <Empty>見つかりませんでした</Empty>)}
      </div>
    )}
  </>);
}

import { useState } from 'react';
import type { Task, Ev, Kind, Status, Pri, InferKey } from './types';
import { KIND_LABEL, STATUS_LABEL, PRI_LABEL } from './types';
import { effectivePri } from './logic';
import { parseYmd, ymd, pad, uid, eod, fmtD } from './util';
import * as db from './db';
import { useStore } from './store';
import { Evidence, PriBadge, confLabel } from './ui';

const Infer = ({ t, k }: { t?: Task; k: InferKey }) => t && t.inferred.includes(k) ? <span className="tag ai">AIの推測</span> : null;

export function TaskModal() {
  const { taskEdit, tasks } = useStore();
  if (!taskEdit) return null;
  const cur = taskEdit.id === 'new' ? undefined : tasks.find(t => t.id === taskEdit.id);
  if (taskEdit.id !== 'new' && !cur) return null;
  return <TaskForm key={taskEdit.id} cur={cur} preset={taskEdit.id === 'new' ? (taskEdit as { preset?: Partial<Task> }).preset : undefined} />;
}

function TaskForm({ cur, preset }: { cur?: Task; preset?: Partial<Task> }) {
  const { closeTask, refresh, toast, now, groups } = useStore();
  const [title, setTitle] = useState(cur?.title ?? preset?.title ?? '');
  const [kind, setKind] = useState<Kind>(cur?.kind ?? 'mine');
  const [status, setStatus] = useState<Status>(cur?.status ?? 'todo');
  const [pri, setPri] = useState<Pri | 'auto'>(cur?.pri ?? 'auto');
  const [date, setDate] = useState(cur?.due ? ymd(cur.due) : '');
  const [time, setTime] = useState(cur?.due && cur.dueHasTime ? `${pad(new Date(cur.due).getHours())}:${pad(new Date(cur.due).getMinutes())}` : '');
  const [owner, setOwner] = useState(cur?.owner ?? '');
  const [requester, setRequester] = useState(cur?.requester ?? '');
  const [note, setNote] = useState(cur?.note ?? '');
  const [group, setGroup] = useState(cur?.group ?? preset?.group ?? '手入力');
  const [confirmDel, setConfirmDel] = useState(false);
  const [err, setErr] = useState('');
  const evidence = cur?.evidence ?? preset?.evidence ?? [];

  const build = (state: Task['state'], forceStatus?: Status): Task | null => {
    if (!title.trim()) { setErr('やることを入力してください'); return null; }
    let due: number | null = null, hasTime = false;
    if (date) { const d = parseYmd(date); if (d == null) { setErr('日付の形式が正しくありません'); return null; } due = eod(d); if (time) { const [h, m] = time.split(':').map(Number); const x = new Date(d); x.setHours(h, m, 0, 0); due = x.getTime(); hasTime = true; } }
    const inferred = new Set<InferKey>(cur?.inferred ?? []);
    if (cur) {
      if (kind !== cur.kind) inferred.delete('kind'); if (due !== (cur.due ?? null)) inferred.delete('due');
      if (owner !== (cur.owner ?? '')) inferred.delete('owner'); if ((forceStatus ?? status) !== cur.status) inferred.delete('status');
      if (pri !== 'auto') inferred.delete('pri');
    }
    const base: Task = cur ?? { id: uid('t'), title: '', kind, status, group, evidence, state, source: 'manual', inferred: [], confidence: 1, reasons: [], createdAt: now, updatedAt: now, srcTs: (preset as Partial<Task> | undefined)?.srcTs };
    return {
      ...base, title: title.trim(), kind, status: forceStatus ?? status, pri: pri === 'auto' ? undefined : pri, due, dueHasTime: hasTime || undefined,
      owner: owner.trim() || undefined, requester: requester.trim() || undefined, note: note.trim() || undefined, group, state,
      inferred: [...inferred], edited: cur ? true : undefined, updatedAt: Date.now(), demo: cur?.demo
    };
  };
  const save = async (state: Task['state'], forceStatus?: Status, msg = '保存しました') => {
    const t = build(state, forceStatus); if (!t) return; await db.put('tasks', t); await refresh(); toast(msg); closeTask();
  };
  const remove = async () => { if (cur) await db.del('tasks', cur.id); await refresh(); toast('削除しました'); closeTask(); };
  const auto = cur ? effectivePri({ ...cur, pri: undefined }, now) : 'C';
  const cand = cur?.state === 'candidate';

  return (
    <div className="modal-bg" onClick={e => { if (e.target === e.currentTarget) closeTask(); }}>
      <div className="modal" role="dialog" aria-label="タスク">
        <div className="modal-h"><h2>{cur ? 'タスクの確認・編集' : 'タスクを追加'}</h2><button className="x" onClick={closeTask} aria-label="閉じる">×</button></div>
        {cand && <div className="banner">この項目はAIの候補です。内容を確認して「承認」すると正式なタスクになります。</div>}
        {cur?.demo && <div className="banner demo">テストデータです(実データとは別)。</div>}
        <label>やること<textarea value={title} onChange={e => setTitle(e.target.value)} rows={2} data-testid="f-title" /></label>
        <div className="row2">
          <label>種類 <Infer t={cur} k="kind" /><select value={kind} onChange={e => setKind(e.target.value as Kind)} data-testid="f-kind">{(Object.keys(KIND_LABEL) as Kind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></label>
          <label>状態 <Infer t={cur} k="status" /><select value={status} onChange={e => setStatus(e.target.value as Status)} data-testid="f-status">{(Object.keys(STATUS_LABEL) as Status[]).map(k => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}</select></label>
        </div>
        <div className="row2">
          <label>優先順位 {pri === 'auto' && <span className="tag ai">自動(AIの推測)</span>}
            <select value={pri} onChange={e => setPri(e.target.value as Pri | 'auto')} data-testid="f-pri">
              <option value="auto">自動({auto}: {PRI_LABEL[auto]})</option>
              {(['S', 'A', 'B', 'C'] as Pri[]).map(p => <option key={p} value={p}>{p}: {PRI_LABEL[p]}</option>)}
            </select></label>
          <label>期限 <Infer t={cur} k="due" /><div className="row2 tight"><input type="date" value={date} onChange={e => setDate(e.target.value)} data-testid="f-date" /><input type="time" value={time} onChange={e => setTime(e.target.value)} disabled={!date} data-testid="f-time" /></div></label>
        </div>
        <div className="row2">
          <label>担当 <Infer t={cur} k="owner" /><input value={owner} onChange={e => setOwner(e.target.value)} placeholder="例: 田中" /></label>
          <label>依頼した人<input value={requester} onChange={e => setRequester(e.target.value)} placeholder="例: 社長" /></label>
        </div>
        <label>メモ<textarea value={note} onChange={e => setNote(e.target.value)} rows={2} /></label>
        {!cur && <label>グループ<select value={group} onChange={e => setGroup(e.target.value)}><option value="手入力">手入力</option>{groups.filter(g => !g.demo).map(g => <option key={g.group}>{g.group}</option>)}</select></label>}
        {cur && cur.reasons.length > 0 && (
          <div className="reasons"><div className="evi-h"><span className="tag ai">AIの推測</span> 判断した理由(信頼度 {confLabel(cur.confidence)})</div><ul>{cur.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul></div>
        )}
        {(cur || evidence.length > 0) && <Evidence ids={evidence} />}
        {err && <div className="err">{err}</div>}
        <div className="btns">
          {cand ? (<>
            <button className="btn gold" onClick={() => save('active', undefined, '承認しました')} data-testid="approve">承認する</button>
            <button className="btn ghost" onClick={() => save('rejected', undefined, '却下しました')} data-testid="reject">却下</button>
            <button className="btn" onClick={() => save('candidate')}>候補のまま保存</button>
          </>) : (<>
            <button className="btn gold" onClick={() => save(cur?.state === 'rejected' ? 'rejected' : 'active')} data-testid="save">保存</button>
            {cur && cur.state === 'active' && cur.status !== 'done' && cur.kind !== 'decision' && <button className="btn" onClick={() => save('active', 'done', '完了にしました')} data-testid="done">完了にする</button>}
            {cur?.state === 'rejected' && <button className="btn" onClick={() => save('active', undefined, '候補から戻しました')}>タスクに戻す</button>}
          </>)}
          {cur && !confirmDel && <button className="btn danger" onClick={() => setConfirmDel(true)} data-testid="del">削除</button>}
          {cur && confirmDel && <span className="confirm">本当に削除しますか？ <button className="btn danger sm" onClick={remove} data-testid="del-yes">削除する</button> <button className="btn ghost sm" onClick={() => setConfirmDel(false)}>やめる</button></span>}
        </div>
      </div>
    </div>
  );
}

export function EventModal() {
  const { evEdit, events } = useStore();
  if (!evEdit) return null;
  const cur = evEdit.id === 'new' ? undefined : events.find(e => e.id === evEdit.id);
  if (evEdit.id !== 'new' && !cur) return null;
  return <EventForm key={evEdit.id + ((evEdit as { day?: number }).day || '')} cur={cur} day={evEdit.id === 'new' ? (evEdit as { day?: number }).day : undefined} />;
}
function EventForm({ cur, day }: { cur?: Ev; day?: number }) {
  const { closeEvent, refresh, toast, now } = useStore();
  const [title, setTitle] = useState(cur?.title ?? '');
  const [date, setDate] = useState(ymd(cur?.start ?? day ?? now));
  const [allDay, setAllDay] = useState(cur?.allDay ?? false);
  const [time, setTime] = useState(cur && !cur.allDay ? `${pad(new Date(cur.start).getHours())}:${pad(new Date(cur.start).getMinutes())}` : '10:00');
  const [note, setNote] = useState(cur?.note ?? ''); const [err, setErr] = useState(''); const [confirmDel, setConfirmDel] = useState(false);
  const cand = cur?.state === 'candidate';
  const save = async (state: Ev['state'], msg: string) => {
    if (!title.trim()) { setErr('予定名を入力してください'); return; }
    const d = parseYmd(date); if (d == null) { setErr('日付が正しくありません'); return; }
    const x = new Date(d); if (!allDay) { const [h, m] = time.split(':').map(Number); x.setHours(h || 0, m || 0, 0, 0); }
    const e: Ev = { ...(cur ?? { id: uid('e'), evidence: [], source: 'manual' as const, createdAt: now }), title: title.trim(), start: x.getTime(), allDay, note: note.trim() || undefined, state } as Ev;
    await db.put('events', e); await refresh(); toast(msg); closeEvent();
  };
  const remove = async () => { if (cur) await db.del('events', cur.id); await refresh(); toast('削除しました'); closeEvent(); };
  return (
    <div className="modal-bg" onClick={e => { if (e.target === e.currentTarget) closeEvent(); }}>
      <div className="modal" role="dialog" aria-label="予定">
        <div className="modal-h"><h2>{cur ? '予定の確認・編集' : '予定を追加'}</h2><button className="x" onClick={closeEvent} aria-label="閉じる">×</button></div>
        {cand && <div className="banner">この予定はAIの候補です。内容を確認して「承認」してください。</div>}
        <label>予定名<input value={title} onChange={e => setTitle(e.target.value)} data-testid="e-title" /></label>
        <div className="row2">
          <label>日付<input type="date" value={date} onChange={e => setDate(e.target.value)} data-testid="e-date" /></label>
          <label>時刻<input type="time" value={time} onChange={e => setTime(e.target.value)} disabled={allDay} data-testid="e-time" /></label>
        </div>
        <label className="chk"><input type="checkbox" checked={allDay} onChange={e => setAllDay(e.target.checked)} /> 終日(時刻なし)</label>
        <label>メモ<textarea value={note} onChange={e => setNote(e.target.value)} rows={2} /></label>
        {cur && cur.evidence.length > 0 && <Evidence ids={cur.evidence} />}
        {err && <div className="err">{err}</div>}
        <div className="btns">
          {cand ? (<><button className="btn gold" onClick={() => save('active', '承認しました')} data-testid="e-approve">承認する</button><button className="btn ghost" onClick={() => save('rejected', '却下しました')}>却下</button></>)
            : <button className="btn gold" onClick={() => save('active', '保存しました')} data-testid="e-save">保存</button>}
          {cur && !confirmDel && <button className="btn danger" onClick={() => setConfirmDel(true)} data-testid="e-del">削除</button>}
          {cur && confirmDel && <span className="confirm">本当に削除しますか？ <button className="btn danger sm" onClick={remove} data-testid="e-del-yes">削除する</button> <button className="btn ghost sm" onClick={() => setConfirmDel(false)}>やめる</button></span>}
        </div>
      </div>
    </div>
  );
}
export { PriBadge, fmtD };

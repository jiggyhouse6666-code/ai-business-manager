import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Msg, Task, Pri } from './types';
import { KIND_LABEL, STATUS_LABEL } from './types';
import { effectivePri, isOverdue, maybeIncomplete } from './logic';
import { fmtD, fmtDT, fmtFull } from './util';
import * as db from './db';
import { useStore } from './store';

export const PriBadge = ({ p, auto }: { p: Pri; auto?: boolean }) => <span className={`pri pri-${p}`} title={auto ? 'AIの推測' : '手動で設定'}>{p}</span>;
export const Chip = ({ on, onClick, children, n }: { on?: boolean; onClick: () => void; children: ReactNode; n?: number }) =>
  <button className={`chip ${on ? 'on' : ''}`} onClick={onClick}>{children}{n != null && <b>{n}</b>}</button>;
export const Section = ({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) =>
  <section className="card"><div className="card-h"><h2>{title}</h2>{right}</div>{children}</section>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;
export const confLabel = (c: number) => c >= 0.65 ? '高' : c >= 0.45 ? '中' : '低';

export function Evidence({ ids, context }: { ids: string[]; context?: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>([]); const [ctx, setCtx] = useState(false); const [full, setFull] = useState<Msg[]>([]);
  useEffect(() => { db.msgsByIds(ids).then(setMsgs); }, [ids.join('|')]);
  useEffect(() => { if (ctx && ids[0]) Promise.all(ids.map(i => db.msgContext(i, 3))).then(a => { const m = new Map<string, Msg>(); a.flat().forEach(x => m.set(x.id, x)); setFull([...m.values()].sort((x, y) => x.ts - y.ts || x.ord - y.ord)); }); }, [ctx, ids.join('|')]);
  if (!ids.length) return <div className="dim small">根拠のLINEメッセージはありません(手入力)</div>;
  const list = ctx && full.length ? full : msgs;
  return (
    <div className="evi">
      <div className="evi-h"><span className="tag fact">事実</span> 元のLINEメッセージ{context !== false && <button className="link" onClick={() => setCtx(!ctx)}>{ctx ? '前後を隠す' : '前後のやりとりを見る'}</button>}</div>
      {list.map(m => (
        <div key={m.id} className={`bubble ${ids.includes(m.id) ? 'hit' : ''}`}>
          <div className="bm"><b>{m.sender}</b><span>{fmtFull(m.ts)}・{m.group}</span></div>
          <div className="bt">{m.text}</div>
        </div>
      ))}
      {!msgs.length && <div className="dim small">元のメッセージが見つかりません(削除された可能性があります)</div>}
    </div>
  );
}

export function dueText(t: Task) { return t.due ? (t.dueHasTime ? fmtDT(t.due) : fmtD(t.due)) : ''; }

export function TaskRow({ t, onApprove, onReject, showGroup }: { t: Task; onApprove?: () => void; onReject?: () => void; showGroup?: boolean }) {
  const { now, openTask } = useStore();
  const p = effectivePri(t, now), late = isOverdue(t, now), stale = maybeIncomplete(t, now);
  const cand = t.state === 'candidate'; const [showL, setShowL] = useState(false);
  return (
    <div className={`task ${t.status === 'done' ? 'done' : ''} ${cand ? 'cand' : ''}`}>
      <div className="task-main" onClick={() => openTask(t.id)} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') openTask(t.id); }}>
        {t.kind !== 'decision' && <PriBadge p={p} auto={!t.pri} />}
        <div className="task-body">
          <div className="task-title">{t.title}</div>
          <div className="task-sub">
            <span className="tag kind">{KIND_LABEL[t.kind]}</span>
            {!cand && t.kind !== 'decision' && <span className="tag st">{STATUS_LABEL[t.status]}</span>}
            {t.due ? <span className={`tag due ${late ? 'late' : ''}`}>{late ? '期限超過 ' : '期限 '}{dueText(t)}</span> : null}
            {stale && <span className="tag warn">未完了の可能性</span>}
            {t.requester && <span className="dim">依頼: {t.requester}</span>}
            {t.owner && t.kind !== 'mine' && t.kind !== 'reply' && <span className="dim">担当: {t.owner}</span>}
            {showGroup && <span className="dim">{t.group}</span>}
            {t.demo && <span className="tag demo">テスト</span>}
            {cand && <span className="tag ai">AIの推測・信頼度{confLabel(t.confidence)}</span>}
          </div>
        </div>
      </div>
      {t.evidence.length > 0 && <div className="task-line"><button className="link small" onClick={() => setShowL(!showL)}>{showL ? 'LINE本文を閉じる' : 'LINE本文を見る(全文)'}</button>{showL && <Evidence ids={t.evidence} context={false} />}</div>}
      {cand && (onApprove || onReject) && (
        <div className="task-act">
          {onApprove && <button className="btn gold sm" onClick={onApprove}>承認</button>}
          {onReject && <button className="btn ghost sm" onClick={onReject}>却下</button>}
        </div>
      )}
    </div>
  );
}

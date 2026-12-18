import { useStore } from '../store';
import { effectivePri, isLongOverdue, isOpen, isOverdue, sortNearest, sortTasks } from '../logic';
import { Section, Empty, TaskRow, Evidence } from '../ui';
import { weekStart, DAY, sod, fmtD, fmtDT } from '../util';
import { sameName } from '../extract';
import * as db from '../db';

export default function Dashboard() {
  const { tasks, events, settings, now, hasDemo, groups, go, openTask, openEvent, refresh, toast } = useStore();
  const open = tasks.filter(t => t.state === 'active' && isOpen(t) && !isLongOverdue(t, now));
  const today = sortTasks(open.filter(t => { const p = effectivePri(t, now); return p === 'S' || p === 'A'; }), now);
  const overdue = open.filter(t => isOverdue(t, now));
  const waitOther = open.filter(t => t.status === 'waiting_other'), waitMe = open.filter(t => t.status === 'waiting_me'), reply = open.filter(t => t.kind === 'reply');
  const cands = tasks.filter(t => t.state === 'candidate').length + events.filter(e => e.state === 'candidate').length;
  const ws = weekStart(now), we = ws + 7 * DAY - 1;
  type Row = { ts: number; id: string; type: 'ev' | 'task'; title: string; time: string; late?: boolean; evi?: string[] };
  const week: Row[] = [
    ...events.filter(e => (e.state === 'active' && e.start >= sod(now) && e.start <= we) || (e.state === 'candidate' && e.start >= sod(now) && e.start <= sod(now) + 2 * DAY - 1)).map(e => ({ ts: e.start, id: e.id, type: 'ev' as const, title: (e.state === 'candidate' ? '【候補】' : '') + e.title, time: e.allDay ? fmtD(e.start) + ' 終日' : fmtDT(e.start), evi: e.evidence })),
    ...open.filter(t => t.due && t.due >= sod(now) && t.due <= we).map(t => ({ ts: t.due!, id: t.id, type: 'task' as const, title: t.title, time: (t.dueHasTime ? fmtDT(t.due!) : fmtD(t.due!)) + ' 期限', evi: t.evidence }))
  ];
  const weekSorted = sortNearest(week, now, r => r.ts);
  const near = sortNearest(events.filter(e => (e.state === 'active' || e.state === 'candidate') && e.start >= sod(now) && e.start <= sod(now) + 2 * DAY - 1), now, e => e.start, e => e.allDay);
  const important = sortTasks(open.filter(t => effectivePri(t, now) === 'S' || (t.kind === 'mine' && t.requester && sameName(t.requester, settings.bossNames))), now).slice(0, 6);
  const hasReal = groups.some(g => !g.demo);
  const tile = (label: string, n: number, f: string, cls = '') => (
    <button className={`tile ${cls}`} onClick={() => go('tasks', { filter: f })} data-testid={`tile-${f}`}><b>{n}</b><span>{label}</span></button>
  );
  const needBackup = (tasks.length > 0 || groups.length > 0) && (!settings.lastBackup || now - settings.lastBackup > 14 * DAY);
  return (<>
    {hasDemo && (
      <div className="banner demo">
        <b>テストデータが入っています。</b>実データとは別の印(テスト)が付いています。
        <button className="btn sm" onClick={async () => { await db.deleteDemo(); await refresh(); toast('テストデータを削除しました'); }} data-testid="del-demo">テストデータを削除</button>
      </div>
    )}
    {!settings.myNames.length && (
      <div className="banner gold"><b>はじめに:</b> LINEでのあなたの名前を設定すると、「自分の仕事」を正しく分けられます。
        <button className="btn gold sm" onClick={() => go('settings')} data-testid="setup-name">名前を設定する</button></div>
    )}
    {!groups.length && (
      <Section title="はじめかた">
        <ol className="steps"><li>LINEのトークを開き、右上のメニュー →「その他」→「トーク履歴を送信」でTXTを保存</li><li>「読込」でそのファイルを選ぶ(複数OK)</li><li>「タスク」の候補を確認して承認</li></ol>
        <div className="btns"><button className="btn gold" onClick={() => go('import')}>LINEを読み込む</button></div>
      </Section>
    )}
    {near.length > 0 && (
      <Section title={`今日・明日の予定・会議(${near.length})`} right={<button className="link" onClick={() => go('calendar')}>カレンダー</button>}>
        {near.map(e => (
          <div key={e.id}>
            <div className="line" onClick={() => openEvent(e.id)} role="button" tabIndex={0}>
              <span className="dot ev" /> <span className="grow"><b>{fmtD(e.start)} {e.allDay ? '終日' : fmtDT(e.start).replace(/^[^ ]* /, '')}</b>　{e.state === 'candidate' ? '【候補】' : ''}{e.title}</span>
            </div>
            {e.evidence.length > 0 && <Evidence ids={e.evidence} context={false} />}
          </div>
        ))}
      </Section>
    )}
    {(tasks.length > 0 || hasReal) && (
      <div className="brief" data-testid="brief">
        <div className="brief-h"><b>今日のブリーフィング</b><span className="dim small">{new Date(now).toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' })}</span></div>
        <div className="brief-s">{overdue.length > 0 && <span className="red-t">期限切れ {overdue.length}件</span>}<span>今日 {today.length}件</span><span>要返信 {reply.length}件</span><span>確認待ち(自分) {waitMe.length}件</span>{cands > 0 && <span className="goldt">未確認の候補 {cands}件</span>}</div>
        {sortTasks([...overdue, ...today.filter(t => !isOverdue(t, now))], now).slice(0, 3).map((t, i) => <div key={t.id}><div className="brief-i" onClick={() => openTask(t.id)} role="button" tabIndex={0}><b>{i + 1}</b><span className="grow">{t.title}</span></div><Evidence ids={t.evidence} context={false} /></div>)}
        {!overdue.length && !today.length && <div className="dim small">今日やるべき仕事はありません</div>}
      </div>
    )}
    {cands > 0 && (
      <button className="cta" onClick={() => go('tasks', { filter: 'cand' })} data-testid="cand-banner"><b>確認待ちの候補 {cands}件</b><span>AIが見つけた仕事・予定です。承認すると正式に入ります →</span></button>
    )}
    <div className="tiles">
      {tile('今日のタスク', today.length, 'today', today.length ? 'hot' : '')}
      {tile('未完了', open.length, 'open')}
      {tile('期限超過', overdue.length, 'overdue', overdue.length ? 'red' : '')}
      {tile('返信待ち(相手)', waitOther.length, 'waiting_other')}
      {tile('確認待ち(自分)', waitMe.length, 'waiting_me')}
      {tile('要返信(自分)', reply.length, 'reply')}
    </div>
    {needBackup && <div className="banner"><b>バックアップがありません。</b>ブラウザの都合でデータが消えることがあります。 <button className="btn sm" onClick={() => go('settings')}>バックアップする</button></div>}
    <Section title={`今日のタスク(${today.length})`} right={<button className="link" onClick={() => go('tasks', { filter: 'today' })}>すべて</button>}>
      {today.length ? today.slice(0, 8).map(t => <TaskRow key={t.id} t={t} />) : <Empty>今日やるべき仕事はありません</Empty>}
    </Section>
    <Section title="重要案件" right={<span className="dim small">S優先・社長からの依頼</span>}>
      {important.length ? important.map(t => <TaskRow key={t.id} t={t} />) : <Empty>重要案件はありません</Empty>}
    </Section>
    <Section title={`今週の予定(${week.length})`} right={<button className="link" onClick={() => go('calendar')}>カレンダー</button>}>
      {week.length ? weekSorted.map(r => (
        <div key={r.type + r.id}>
          <div className="line" onClick={() => r.type === 'ev' ? openEvent(r.id) : openTask(r.id)} role="button" tabIndex={0}>
            <span className={`dot ${r.type}`} /> <span className="grow">{r.title}</span><span className="dim small">{r.time}</span>
          </div>
          {r.evi && r.evi.length > 0 && <Evidence ids={r.evi} context={false} />}
        </div>
      )) : <Empty>今週の予定・期限はありません</Empty>}
    </Section>
  </>);
}

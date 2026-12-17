// データを守る仕組み: 変更前の退避(スナップショット)・件数の比較・消えたものだけ戻す
// 保存先は既存の kv ストア(データベースの作りは変えない)。メッセージ本文は大きいので件数だけ記録する。
import * as db from './db';
import type { Task, Ev, ImportRec, Settings } from './types';

export type Counts = { messages: number; tasks: number; cand: number; active: number; rejected: number; open: number; events: number; evActive: number; imports: number };
export type SnapKind = 'base' | 'manual' | 'auto';
export type Snap = { key: string; at: number; kind: SnapKind; reason: string; counts: Counts; tasks: Task[]; events: Ev[]; imports: ImportRec[]; settings: Settings };

export async function counts(): Promise<Counts> {
  const [tasks, events, messages, imports] = await Promise.all([db.all<Task>('tasks'), db.all<Ev>('events'), db.count('messages'), db.count('imports')]);
  const act = tasks.filter(t => t.state === 'active');
  return {
    messages, tasks: tasks.length, cand: tasks.filter(t => t.state === 'candidate').length, active: act.length, rejected: tasks.filter(t => t.state === 'rejected').length,
    open: act.filter(t => t.kind !== 'decision' && t.status !== 'done' && t.status !== 'hold').length,
    events: events.length, evActive: events.filter(e => e.state === 'active').length, imports
  };
}

const KEEP: Record<SnapKind, number> = { base: 1, manual: 3, auto: 5 };
export async function listSnaps(): Promise<Snap[]> {
  const all = await db.all<{ key: string }>('kv');
  return (all.filter(x => x.key.startsWith('snap_')) as unknown as Snap[]).sort((a, b) => b.at - a.at);
}
export async function takeSnap(kind: SnapKind, reason: string): Promise<Snap> {
  const [tasks, events, imports, settings, c] = await Promise.all([db.all<Task>('tasks'), db.all<Ev>('events'), db.all<ImportRec>('imports'), db.getSettings(), counts()]);
  const at = Date.now();
  const snap: Snap = { key: `snap_${kind}_${at}`, at, kind, reason, counts: c, tasks, events, imports, settings };
  await db.put('kv', snap);
  const mine = (await listSnaps()).filter(s => s.kind === kind);
  const drop = mine.slice(KEEP[kind]).map(s => s.key);
  if (drop.length) await db.delMany('kv', drop);
  return snap;
}
/** 2.0の変更を始める前の状態を、1つだけ消さずに残す。あれば何もしない */
export async function ensureBase(): Promise<void> {
  const ss = await listSnaps();
  if (!ss.some(s => s.kind === 'base')) await takeSnap('base', '改善を始める前の状態');
}
/** 最後の退避から間があいていれば、自動で退避する */
export async function autoSnap(reason: string, minGapMs: number): Promise<Snap | null> {
  const last = (await listSnaps()).find(s => s.kind === 'auto');
  if (last && Date.now() - last.at < minGapMs) return last;
  return takeSnap('auto', reason);
}

/** 退避と今を比べる。承認・却下・完了したタスクや有効な予定が減っていたら、その内容を返す */
export async function lost(snap: Snap): Promise<{ tasks: Task[]; events: Ev[]; messages: number }> {
  const [ts, es, m] = await Promise.all([db.all<Task>('tasks'), db.all<Ev>('events'), db.count('messages')]);
  const tid = new Set(ts.map(t => t.id)), eid = new Set(es.map(e => e.id));
  return {
    // 候補(まだ確認していないもの)は再抽出で入れ替わるのが正常なので、数えない
    tasks: snap.tasks.filter(t => t.state !== 'candidate' && !tid.has(t.id)),
    events: snap.events.filter(e => e.state !== 'candidate' && !eid.has(e.id)),
    messages: Math.max(0, snap.counts.messages - m)
  };
}
/** 退避にあって今ないものだけ戻す(いまある分は変えない) */
export async function restoreMissing(snap: Snap, includeCandidates = false): Promise<{ tasks: number; events: number }> {
  const [ts, es] = await Promise.all([db.all<Task>('tasks'), db.all<Ev>('events')]);
  const tid = new Set(ts.map(t => t.id)), eid = new Set(es.map(e => e.id));
  const bt = snap.tasks.filter(t => !tid.has(t.id) && (includeCandidates || t.state !== 'candidate'));
  const be = snap.events.filter(e => !eid.has(e.id) && (includeCandidates || e.state !== 'candidate'));
  await db.putMany('tasks', bt); await db.putMany('events', be);
  return { tasks: bt.length, events: be.length };
}
/** 退避の時点の「承認・却下・完了」などの状態に戻す(その後に変えた分は上書きされる) */
export async function restoreStates(snap: Snap): Promise<number> {
  const cur = new Map((await db.all<Task>('tasks')).map(t => [t.id, t]));
  const back = snap.tasks.filter(t => { const c = cur.get(t.id); return c && (c.state !== t.state || c.status !== t.status); });
  await db.putMany('tasks', back); return back.length;
}

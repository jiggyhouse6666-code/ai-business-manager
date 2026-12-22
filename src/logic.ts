import type { Task, Pri } from './types';
import { DAY, eod, weekStart } from './util';

/** 予定の並び: 今から先のものを近い順に上へ。もう過ぎたものは、その下に新しい順 */
export function sortNearest<T>(arr: T[], now: number, ts: (x: T) => number, allDay?: (x: T) => boolean): T[] {
  const isUp = (x: T) => (allDay && allDay(x) ? eod(ts(x)) : ts(x)) >= now;
  const up = arr.filter(isUp).sort((a, b) => ts(a) - ts(b));
  const past = arr.filter(x => !isUp(x)).sort((a, b) => ts(b) - ts(a));
  return [...up, ...past];
}

/** 会議・打ち合わせの予定か */
export const isMeeting = (title: string) => /会議|ミーティング|MTG|mtg|打ち合わせ|打合せ|定例|面談|商談|面接/.test(title);
export const isOpen = (t: Task) => t.state === 'active' && t.kind !== 'decision' && t.status !== 'done' && t.status !== 'hold';
/** 期限を3週間以上過ぎたものは、秘書・ホームの「今やること」には出さない(タスク一覧には残る) */
export const isLongOverdue = (t: Task, now: number) => !!t.due && now - t.due > 21 * 86400000;
export const isOverdue = (t: Task, now: number) => isOpen(t) && !!t.due && t.due < now;

export function effectivePri(t: Task, now: number): Pri {
  if (t.pri) return t.pri;
  if (t.toMe && t.status !== 'done' && !t.urgent && !isOverdue(t, now) && t.state !== 'rejected') { if (t.due && t.due <= eod(now) + DAY) return 'S'; return 'A'; }   // あなた宛は、少なくとも重要度A
  if (t.urgent || isOverdue(t, now)) return 'S';
  if (t.due) {
    if (t.due <= eod(now) + DAY) return 'A'; // 今日と明日は重要度A
    if (t.due <= weekStart(now) + 7 * DAY - 1) return 'B';
    return 'C';
  }
  return 'C';
}
// 未完了の可能性: 返事や完了の連絡がないまま日が経っている
export function maybeIncomplete(t: Task, now: number) {
  if (!isOpen(t) || t.status === 'waiting_me') return false;
  const age = now - (t.srcTs || t.createdAt);
  return age > (t.status === 'waiting_other' ? 3 : 2) * DAY;
}
export const PRI_ORDER: Record<Pri, number> = { S: 0, A: 1, B: 2, C: 3 };
// 並び順: 期限が「今」に近いものから(過ぎたものも近ければ上)。期限なしは最後(新しい順)。同じ日は優先度順。
// byNew=true: 元のLINEが新しいものから順(自分宛だけは先頭に固定)
export function sortTasks(ts: Task[], now: number, byNew = false) {
  const dist = (t: Task) => (t.due ? Math.abs(t.due - now) : 9e15);
  const day = (t: Task) => (t.due ? Math.floor(dist(t) / DAY) : 9e9);
  const me = (t: Task) => (t.toMe && t.status !== 'done' && t.state !== 'rejected' ? 0 : 1);
  if (byNew) return [...ts].sort((a, b) => me(a) - me(b) || (b.srcTs || b.createdAt) - (a.srcTs || a.createdAt));
  return [...ts].sort((a, b) => me(a) - me(b) || day(a) - day(b) || PRI_ORDER[effectivePri(a, now)] - PRI_ORDER[effectivePri(b, now)] || dist(a) - dist(b) || (b.srcTs || 0) - (a.srcTs || 0));
}

import type { Task, Pri } from './types';
import { DAY, eod, weekStart } from './util';

export const isOpen = (t: Task) => t.state === 'active' && t.kind !== 'decision' && t.status !== 'done' && t.status !== 'hold';
export const isOverdue = (t: Task, now: number) => isOpen(t) && !!t.due && t.due < now;

export function effectivePri(t: Task, now: number): Pri {
  if (t.pri) return t.pri;
  if (t.urgent || isOverdue(t, now)) return 'S';
  if (t.due) {
    if (t.due <= eod(now)) return 'A';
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
export function sortTasks(ts: Task[], now: number) {
  return [...ts].sort((a, b) => PRI_ORDER[effectivePri(a, now)] - PRI_ORDER[effectivePri(b, now)] || (a.due || 9e15) - (b.due || 9e15) || (b.srcTs || 0) - (a.srcTs || 0));
}

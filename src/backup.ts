import * as db from './db';
import type { Msg, Task, Ev, ImportRec, Settings } from './types';

export const FORMAT = 'ai-business-manager-backup';
export async function exportAll(includeMessages = true): Promise<string> {
  const [messages, tasks, events, imports, settings] = await Promise.all([
    includeMessages ? db.all<Msg>('messages') : Promise.resolve([] as Msg[]), db.all<Task>('tasks'), db.all<Ev>('events'), db.all<ImportRec>('imports'), db.getSettings()
  ]);
  return JSON.stringify({ format: FORMAT, version: 1, exportedAt: Date.now(), includeMessages, settings, tasks, events, imports, messages });
}
export type RestoreResult = { messages: number; tasks: number; events: number; imports: number };
export async function restore(text: string, mode: 'replace' | 'merge'): Promise<RestoreResult> {
  let j: any; try { j = JSON.parse(text); } catch { throw new Error('JSONとして読めません。このアプリで書き出したバックアップファイルを選んでください。'); }
  if (!j || j.format !== FORMAT) throw new Error('このアプリのバックアップファイルではありません。');
  const arr = (x: unknown) => Array.isArray(x) ? x : [];
  if (mode === 'replace') await db.wipeAll();
  const cur = mode === 'merge' ? await db.getSettings() : null;
  const keepT = new Set(mode === 'merge' ? (await db.all<Task>('tasks')).map(t => t.id) : []);
  const keepE = new Set(mode === 'merge' ? (await db.all<Ev>('events')).map(t => t.id) : []);
  const keepM = mode === 'merge' ? await db.msgKeys() : new Set<string>();
  const tasks = arr(j.tasks).filter((t: Task) => t && t.id && !keepT.has(t.id)), events = arr(j.events).filter((e: Ev) => e && e.id && !keepE.has(e.id));
  const messages = arr(j.messages).filter((m: Msg) => m && m.id && !keepM.has(m.id)), imports = arr(j.imports);
  for (let i = 0; i < messages.length; i += 5000) await db.putMany('messages', messages.slice(i, i + 5000));
  await db.putMany('tasks', tasks); await db.putMany('events', events); await db.putMany('imports', imports);
  if (j.settings) {
    const s = j.settings as Settings;
    await db.saveSettings(cur ? { ...s, myNames: [...new Set([...cur.myNames, ...(s.myNames || [])])], bossNames: [...new Set([...cur.bossNames, ...(s.bossNames || [])])], lastBackup: cur.lastBackup } : s);
  }
  return { messages: messages.length, tasks: tasks.length, events: events.length, imports: imports.length };
}
export function download(name: string, text: string, mime = 'application/json') {
  const blob = new Blob([text], { type: mime + ';charset=utf-8' }); const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export async function shareFile(name: string, text: string, mime = 'application/json'): Promise<boolean> {
  try {
    const f = new File([text], name, { type: mime });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.canShare && nav.canShare({ files: [f] })) { await nav.share({ files: [f], title: name }); return true; }
  } catch (e) { if ((e as Error).name === 'AbortError') return true; }
  return false;
}
export async function persistStatus(): Promise<{ persisted: boolean; usage?: number; quota?: number }> {
  try {
    const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
    const est = navigator.storage?.estimate ? await navigator.storage.estimate() : {};
    return { persisted, usage: est.usage, quota: est.quota };
  } catch { return { persisted: false }; }
}
export async function requestPersist(): Promise<boolean> { try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; } }

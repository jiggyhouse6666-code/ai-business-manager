import type { Msg, Task, Ev, ImportRec, Settings } from './types';
import { DEFAULT_SETTINGS } from './types';

const NAME = 'ai-business-manager', VER = 1;
export type StoreName = 'messages' | 'tasks' | 'events' | 'imports' | 'kv';
let dbp: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(NAME, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      const m = d.createObjectStore('messages', { keyPath: 'id' });
      m.createIndex('group', 'group'); m.createIndex('gts', ['group', 'ts']); m.createIndex('importId', 'importId'); m.createIndex('demo', 'demo');
      d.createObjectStore('tasks', { keyPath: 'id' });
      d.createObjectStore('events', { keyPath: 'id' });
      d.createObjectStore('imports', { keyPath: 'id' });
      d.createObjectStore('kv', { keyPath: 'key' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
const p = <T,>(rq: IDBRequest<T>) => new Promise<T>((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
const done = (tx: IDBTransaction) => new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });

export async function all<T>(s: StoreName): Promise<T[]> { const d = await openDb(); return p(d.transaction(s).objectStore(s).getAll()) as Promise<T[]>; }
export async function get<T>(s: StoreName, k: string): Promise<T | undefined> { const d = await openDb(); return p(d.transaction(s).objectStore(s).get(k)) as Promise<T | undefined>; }
export async function put(s: StoreName, v: unknown) { const d = await openDb(); const tx = d.transaction(s, 'readwrite'); tx.objectStore(s).put(v); await done(tx); }
export async function putMany(s: StoreName, vs: unknown[]) {
  if (!vs.length) return; const d = await openDb(); const tx = d.transaction(s, 'readwrite'); const o = tx.objectStore(s);
  for (const v of vs) o.put(v); await done(tx);
}
export async function del(s: StoreName, k: string) { const d = await openDb(); const tx = d.transaction(s, 'readwrite'); tx.objectStore(s).delete(k); await done(tx); }
export async function delMany(s: StoreName, ks: string[]) {
  if (!ks.length) return; const d = await openDb(); const tx = d.transaction(s, 'readwrite'); const o = tx.objectStore(s);
  for (const k of ks) o.delete(k); await done(tx);
}
export async function clearStore(s: StoreName) { const d = await openDb(); const tx = d.transaction(s, 'readwrite'); tx.objectStore(s).clear(); await done(tx); }
export async function count(s: StoreName): Promise<number> { const d = await openDb(); return p(d.transaction(s).objectStore(s).count()); }

export async function msgKeys(): Promise<Set<string>> {
  const d = await openDb(); const ks = await p(d.transaction('messages').objectStore('messages').getAllKeys());
  return new Set(ks as string[]);
}
export async function msgsByGroup(group: string): Promise<Msg[]> {
  const d = await openDb(); const r = await p(d.transaction('messages').objectStore('messages').index('group').getAll(group)) as Msg[];
  return r.sort((a, b) => a.ts - b.ts || a.ord - b.ord);
}
export async function msgsByIds(ids: string[]): Promise<Msg[]> {
  const d = await openDb(); const o = d.transaction('messages').objectStore('messages');
  const r = await Promise.all(ids.map(i => p(o.get(i)))) as (Msg | undefined)[];
  return r.filter((x): x is Msg => !!x).sort((a, b) => a.ts - b.ts || a.ord - b.ord);
}
export async function msgContext(id: string, n = 3): Promise<Msg[]> {
  const m = await get<Msg>('messages', id); if (!m) return [];
  const d = await openDb(); const ix = d.transaction('messages').objectStore('messages').index('gts');
  const arr = (await p(ix.getAll(IDBKeyRange.bound([m.group, m.ts - 6 * 3600e3], [m.group, m.ts + 6 * 3600e3])))) as Msg[];
  arr.sort((a, b) => a.ts - b.ts || a.ord - b.ord);
  const i = arr.findIndex(x => x.id === id); if (i < 0) return [m];
  return arr.slice(Math.max(0, i - n), i + n + 1);
}
export async function searchMsgs(q: string, limit = 60): Promise<Msg[]> {
  const words = q.split(/[\s　]+/).filter(Boolean).map(w => w.toLowerCase()); if (!words.length) return [];
  const d = await openDb(); const out: Msg[] = [];
  await new Promise<void>((res, rej) => {
    const rq = d.transaction('messages').objectStore('messages').openCursor();
    rq.onsuccess = () => {
      const c = rq.result; if (!c) return res();
      const m = c.value as Msg; const t = (m.text + ' ' + m.sender).toLowerCase();
      if (!m.sys && words.every(w => t.includes(w))) { out.push(m); }
      c.continue();
    }; rq.onerror = () => rej(rq.error);
  });
  return out.sort((a, b) => b.ts - a.ts).slice(0, limit);
}
export async function getSettings(): Promise<Settings> {
  const r = await get<{ key: string; value: Settings }>('kv', 'settings');
  return { ...DEFAULT_SETTINGS, ...(r?.value || {}) };
}
export async function saveSettings(s: Settings) { await put('kv', { key: 'settings', value: s }); }
export async function groupStats(): Promise<{ group: string; count: number; from: number; to: number; demo: boolean }[]> {
  const d = await openDb(); const map = new Map<string, { group: string; count: number; from: number; to: number; demo: boolean }>();
  await new Promise<void>((res, rej) => {
    const rq = d.transaction('messages').objectStore('messages').openCursor();
    rq.onsuccess = () => {
      const c = rq.result; if (!c) return res(); const m = c.value as Msg;
      const g = map.get(m.group) || { group: m.group, count: 0, from: Infinity, to: 0, demo: !!m.demo };
      g.count++; g.from = Math.min(g.from, m.ts); g.to = Math.max(g.to, m.ts); map.set(m.group, g); c.continue();
    }; rq.onerror = () => rej(rq.error);
  });
  return [...map.values()].sort((a, b) => b.to - a.to);
}
export async function sendersOf(group?: string): Promise<{ name: string; n: number }[]> {
  const d = await openDb(); const map = new Map<string, number>();
  await new Promise<void>((res, rej) => {
    const o = d.transaction('messages').objectStore('messages');
    const rq = group ? o.index('group').openCursor(group) : o.openCursor();
    rq.onsuccess = () => {
      const c = rq.result; if (!c) return res(); const m = c.value as Msg;
      if (!m.sys && !m.demo) map.set(m.sender, (map.get(m.sender) || 0) + 1); c.continue();
    }; rq.onerror = () => rej(rq.error);
  });
  return [...map.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n);
}
export async function deleteGroup(group: string) {
  const d = await openDb(); const tx = d.transaction(['messages', 'tasks', 'events', 'imports'], 'readwrite');
  const mk = await p(tx.objectStore('messages').index('group').getAllKeys(group));
  for (const k of mk) tx.objectStore('messages').delete(k);
  const ts = (await p(tx.objectStore('tasks').getAll())) as Task[];
  for (const t of ts) if (t.group === group) tx.objectStore('tasks').delete(t.id);
  const es = (await p(tx.objectStore('events').getAll())) as Ev[];
  for (const e of es) if (e.group === group) tx.objectStore('events').delete(e.id);
  const ims = (await p(tx.objectStore('imports').getAll())) as ImportRec[];
  for (const i of ims) if (i.group === group) tx.objectStore('imports').delete(i.id);
  await done(tx);
}
export async function deleteDemo() {
  const d = await openDb(); const tx = d.transaction(['messages', 'tasks', 'events', 'imports'], 'readwrite');
  const ms = (await p(tx.objectStore('messages').getAll())) as Msg[];
  for (const m of ms) if (m.demo) tx.objectStore('messages').delete(m.id);
  for (const s of ['tasks', 'events', 'imports'] as const) {
    const xs = (await p(tx.objectStore(s).getAll())) as { id: string; demo?: boolean }[];
    for (const x of xs) if (x.demo) tx.objectStore(s).delete(x.id);
  }
  await done(tx);
}
export async function wipeAll() {
  const d = await openDb(); const tx = d.transaction(['messages', 'tasks', 'events', 'imports', 'kv'], 'readwrite');
  for (const s of ['messages', 'tasks', 'events', 'imports', 'kv']) tx.objectStore(s).clear();
  await done(tx);
}

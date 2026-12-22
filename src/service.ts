import type { Msg, Task, Ev, ImportRec } from './types';
import * as db from './db';
import { parseLine, buildMessages } from './parser';
import type { ParsedFile } from './parser';
import { extractGroup } from './extract';
import { DEMO_SETTINGS, demoFiles } from './demo';
import { uid } from './util';
import { autoSnap, lost, restoreMissing } from './safety';

export type Preview = { id: string; pf: ParsedFile; group: string; newCount: number; dupCount: number; from: number; to: number };

export async function readFile(f: File): Promise<string> {
  const buf = await f.arrayBuffer();
  const u8 = new Uint8Array(buf);
  // UTF-8が基本。UTF-16(BOMつき)で書き出された場合にも対応
  if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  return new TextDecoder('utf-8').decode(buf);
}
export async function makePreview(fileName: string, text: string, keys?: Set<string>): Promise<Preview> {
  const pf = parseLine(text, fileName);
  const k = keys || await db.msgKeys();
  const ms = buildMessages(pf, pf.group, 'p', false);
  let nw = 0; for (const m of ms) if (!k.has(m.id)) nw++;
  const real = ms.filter(m => !m.sys);
  return { id: uid('pv'), pf, group: pf.group, newCount: nw, dupCount: ms.length - nw, from: real.length ? Math.min(...real.map(m => m.ts)) : 0, to: real.length ? Math.max(...real.map(m => m.ts)) : 0 };
}
export async function recount(p: Preview, group: string, keys: Set<string>): Promise<Preview> {
  const ms = buildMessages(p.pf, group, 'p', false); let nw = 0; for (const m of ms) if (!keys.has(m.id)) nw++;
  return { ...p, group, newCount: nw, dupCount: ms.length - nw };
}
export type CommitResult = { added: number; dup: number; groups: string[] };
export async function commit(items: Preview[], demo = false): Promise<CommitResult> {
  const keys = await db.msgKeys(); let added = 0, dup = 0; const groups: string[] = [];
  for (const p of items) {
    const importId = uid('i');
    const ms = buildMessages(p.pf, p.group, importId, demo);
    const fresh: Msg[] = []; for (const m of ms) if (!keys.has(m.id)) { fresh.push(m); keys.add(m.id); }
    // 以前の読み込みで途中までしか読めていなかったメッセージ(同じ時刻・送信者で本文が短い)は、新しい完全版に置き換える
    if (fresh.length) {
      const old = (await db.all<Msg>('messages')).filter(o => o.group === p.group); const by = new Map<string, Msg[]>();
      for (const o of old) { const k = o.ts + '|' + o.sender; (by.get(k) || by.set(k, []).get(k)!).push(o); }
      const gone: string[] = [];
      for (const m of fresh) for (const o of by.get(m.ts + '|' + m.sender) || []) if (o.text.length < m.text.length && m.text.startsWith(o.text.trim()) && o.text.trim().length > 0) gone.push(o.id);
      if (gone.length) await db.delMany('messages', gone);
    }
    await db.putMany('messages', fresh);
    const real = ms.filter(m => !m.sys);
    const rec: ImportRec = { id: importId, fileName: p.pf.fileName, group: p.group, at: Date.now(), added: fresh.length, dup: ms.length - fresh.length, total: ms.length, from: real.length ? Math.min(...real.map(m => m.ts)) : 0, to: real.length ? Math.max(...real.map(m => m.ts)) : 0, ...(demo ? { demo: true } : {}) };
    await db.put('imports', rec);
    added += fresh.length; dup += ms.length - fresh.length; if (!groups.includes(p.group)) groups.push(p.group);
  }
  return { added, dup, groups };
}
export async function loadDemo(): Promise<CommitResult> {
  const items: Preview[] = [];
  const keys = await db.msgKeys();
  for (const f of demoFiles(Date.now())) items.push(await makePreview(f.fileName, f.text, keys));
  return commit(items, true);
}

export type ExResult = { newTasks: number; newEvents: number; removed: number; autoDone: number; warn?: string };
// 再抽出の前に退避し、終わったら比べる。承認・却下・完了したものや有効な予定が減っていたら、自動で戻す
export async function reextract(groups?: string[]): Promise<ExResult> {
  const snap = await autoSnap('再抽出の前', 30 * 60e3);
  const r = await reextractCore(groups);
  if (snap) {
    const l = await lost(snap);
    if (l.tasks.length || l.events.length) { await restoreMissing(snap); return { ...r, warn: `承認済みなどの ${l.tasks.length + l.events.length} 件が消えかけたので、自動で戻しました` }; }
  }
  return r;
}
async function reextractCore(groups?: string[]): Promise<ExResult> {
  const settings = await db.getSettings();
  const stats = await db.groupStats();
  const targets = groups ? stats.filter(g => groups.includes(g.group)) : stats;
  const oldT = new Map((await db.all<Task>('tasks')).map(t => [t.id, t]));
  const oldE = new Map((await db.all<Ev>('events')).map(e => [e.id, e]));
  const now = Date.now(); let newTasks = 0, newEvents = 0, removed = 0, autoDone = 0;
  const putT: Task[] = [], putE: Ev[] = [], delT: string[] = [], delE: string[] = [];
  for (const g of targets) {
    await new Promise(r => setTimeout(r));
    const msgs = await db.msgsByGroup(g.group);
    const S = g.demo ? DEMO_SETTINGS : settings;
    const r = extractGroup(msgs, S, now, g.group);
    const seenT = new Set(r.tasks.map(t => t.id)), seenE = new Set(r.events.map(e => e.id));
    for (const t of r.tasks) {
      const o = oldT.get(t.id);
      if (!o) { putT.push(t); newTasks++; }
      else if (o.source === 'rule' && o.state === 'candidate' && !o.edited) putT.push({ ...t, createdAt: o.createdAt });
      else if (o.state === 'active' && t.toMe && !o.toMe) putT.push({ ...o, toMe: true });
      else if (o.state === 'active' && !o.edited && o.status !== 'done' && (t.status === 'done' || (t.status === 'waiting_me' && o.status !== 'waiting_me'))) {
        // 承認済みのタスクに、あとから「完了しました」等の連絡が来た → 自動で状態を更新(推測の印つき)
        putT.push({ ...o, status: t.status, inferred: [...new Set([...(o.inferred || []), 'status' as const])], reasons: [...(o.reasons || []), ...t.reasons.filter(x => !(o.reasons || []).includes(x))], evidence: t.evidence.length ? t.evidence : o.evidence }); autoDone++;
      }   // まだ確認していない候補は最新の判定に更新
    }
    for (const e of r.events) { if (!oldE.has(e.id)) { putE.push(e); newEvents++; } }
    for (const o of oldT.values()) if (o.group === g.group && o.source === 'rule' && o.state === 'candidate' && !o.edited && !seenT.has(o.id)) { delT.push(o.id); removed++; }
    for (const o of oldE.values()) if (o.group === g.group && o.source === 'rule' && o.state === 'candidate' && !seenE.has(o.id)) delE.push(o.id);
  }
  await db.putMany('tasks', putT); await db.putMany('events', putE);
  await db.delMany('tasks', delT); await db.delMany('events', delE);
  return { newTasks, newEvents, removed, autoDone };
}

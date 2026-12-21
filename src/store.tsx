import { syncLive } from './live';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Task, Ev, ImportRec, Settings } from './types';
import { DEFAULT_SETTINGS } from './types';
import * as db from './db';
import { ensureBase, autoSnap } from './safety';
import { reextract } from './service';

export type View = 'home' | 'tasks' | 'secretary' | 'calendar' | 'import' | 'settings';
export type Nav = { view: View; opts?: { filter?: string; group?: string }; n: number };
export type GroupStat = Awaited<ReturnType<typeof db.groupStats>>[number];
export type TaskEdit = { id: string } | { id: 'new'; preset?: Partial<Task> } | null;
export type EvEdit = { id: string } | { id: 'new'; day?: number } | null;

type Store = {
  tasks: Task[]; events: Ev[]; imports: ImportRec[]; settings: Settings; groups: GroupStat[]; ready: boolean; now: number; hasDemo: boolean;
  refresh: () => Promise<void>; toast: (m: string) => void; busy: (m: string | null) => void;
  nav: Nav; go: (v: View, opts?: Nav['opts']) => void;
  taskEdit: TaskEdit; openTask: (id: string, preset?: Partial<Task>) => void; closeTask: () => void;
  evEdit: EvEdit; openEvent: (id: string, day?: number) => void; closeEvent: () => void;
  busyMsg: string | null; toastMsg: string | null;
};
const Ctx = createContext<Store>(null as unknown as Store);
export const useStore = () => useContext(Ctx);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = useState<Task[]>([]); const [events, setEvents] = useState<Ev[]>([]);
  const [imports, setImports] = useState<ImportRec[]>([]); const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [groups, setGroups] = useState<GroupStat[]>([]); const [ready, setReady] = useState(false); const [now, setNow] = useState(Date.now());
  const [nav, setNav] = useState<Nav>({ view: 'home', n: 0 });
  const [taskEdit, setTaskEdit] = useState<TaskEdit>(null); const [evEdit, setEvEdit] = useState<EvEdit>(null);
  const [busyMsg, setBusyMsg] = useState<string | null>(null); const [toastMsg, setToastMsg] = useState<string | null>(null);
  const tt = useRef<number>(0);

  const refresh = useCallback(async () => {
    const [t, e, i, s, g] = await Promise.all([db.all<Task>('tasks'), db.all<Ev>('events'), db.all<ImportRec>('imports'), db.getSettings(), db.groupStats()]);
    const c = new Date(); c.setMonth(c.getMonth() - 2); c.setHours(0, 0, 0, 0); const y0 = c.getTime();   // 2か月より前のものは出さない(データは消さず、表示だけ)
    setTasks(t.filter(x => Math.max(x.srcTs || 0, x.due || 0) >= y0)); setEvents(e.filter(x => x.start >= y0)); setImports(i.sort((a, b) => b.at - a.at)); setSettings(s); setGroups(g); setNow(Date.now()); setReady(true);
  }, []);
  useEffect(() => { refresh().catch(err => { console.error(err); setReady(true); }); const iv = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(iv); }, [refresh]);
  // データを守る退避: 最初の1回(改善前の状態)と、1日1回の自動退避
  useEffect(() => { if (!ready) return; (async () => { try { await ensureBase(); await autoSnap('1日1回の自動退避', 20 * 3600e3);
      // 抽出ルールを変えた版では、読み込み済みのトークにも1回だけ当てはめる(承認・却下したものは変えない)
      const RULE_VER = '2026-12-21-mention'; const rv = await db.get<{ key: string; value: string }>('kv', 'ruleVer');
      if (rv?.value !== RULE_VER) { if (await db.count('messages')) { await autoSnap('抽出ルール更新の前', 0); await reextract(); await refresh(); } await db.put('kv', { key: 'ruleVer', value: RULE_VER }); } } catch (e) { console.error(e); } })(); }, [ready]);
  // LINEリアルタイム取り込み(アプリを開いている間、30秒ごと＋画面に戻ったとき)
  const syncing = useRef(false);
  useEffect(() => {
    if (!ready || !settings.liveUrl) return;
    const run = async () => { if (syncing.current) return; syncing.current = true; try { const r = await syncLive(); if (r.added) { await refresh(); setToastMsg(`LINEの新着 ${r.added}件を取り込みました`); clearTimeout(tt.current); tt.current = window.setTimeout(() => setToastMsg(null), 3200); } } catch (e) { console.error(e); } finally { syncing.current = false; } };
    run(); const iv = setInterval(run, 30000); const vis = () => { if (document.visibilityState === 'visible') run(); }; document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', vis); };
  }, [ready, settings.liveUrl, refresh]);
  const toast = useCallback((m: string) => { setToastMsg(m); clearTimeout(tt.current); tt.current = window.setTimeout(() => setToastMsg(null), 3200); }, []);
  const go = useCallback((view: View, opts?: Nav['opts']) => { setNav(p => ({ view, opts, n: p.n + 1 })); window.scrollTo(0, 0); }, []);
  const hasDemo = tasks.some(t => t.demo) || events.some(e => e.demo) || groups.some(g => g.demo);
  const v: Store = {
    tasks, events, imports, settings, groups, ready, now, hasDemo, refresh, toast, busy: setBusyMsg, nav, go,
    taskEdit, openTask: (id, preset) => setTaskEdit(id === 'new' ? { id: 'new', preset } : { id }), closeTask: () => setTaskEdit(null),
    evEdit, openEvent: (id, day) => setEvEdit(id === 'new' ? { id: 'new', day } : { id }), closeEvent: () => setEvEdit(null), busyMsg, toastMsg
  };
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}

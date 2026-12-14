import type { Task, Ev, Settings, Kind, Status, Pri, InferKey } from './types';
import * as db from './db';
import { DAY, fmtFull, ymd, fnv, parseYmd, pad, clip } from './util';

export const SCHEMA = `{"tasks":[{"title":"やること(短く)","kind":"mine|delegated|check|reply|decision","owner":"担当者","requester":"依頼した人","due":"YYYY-MM-DD か null","priority":"S|A|B|C","status":"todo|doing|waiting_other|waiting_me|done|hold","evidence":["M12"],"inferred":["due","priority","kind"],"confidence":0.0,"reason":"そう判断した理由"}],"events":[{"title":"予定名","start":"YYYY-MM-DDTHH:mm か YYYY-MM-DD","evidence":["M3"]}]}`;

export async function buildExport(o: { group?: string; days: number; max: number; includeDemo?: boolean }, settings: Settings) {
  const stats = await db.groupStats(); const now = Date.now();
  const gs = stats.filter(g => (o.includeDemo || !g.demo) && (!o.group || g.group === o.group));
  let all: { m: import('./types').Msg }[] = [];
  for (const g of gs) { for (const m of await db.msgsByGroup(g.group)) if (!m.sys && (!o.days || m.ts >= now - o.days * DAY)) all.push({ m }); }
  all.sort((a, b) => a.m.ts - b.m.ts);
  const skipped = Math.max(0, all.length - o.max); all = all.slice(-o.max);
  const map: Record<string, string> = {}; const lines: string[] = []; let lastG = '';
  all.forEach(({ m }, i) => {
    const key = 'M' + (i + 1); map[key] = m.id;
    if (m.group !== lastG) { lines.push(`\n## グループ: ${m.group}`); lastG = m.group; }
    lines.push(`${key} ${ymd(m.ts)} ${pad(new Date(m.ts).getHours())}:${pad(new Date(m.ts).getMinutes())} ${m.sender}: ${clip(m.text, 400)}`);
  });
  const me = settings.myNames.join('、') || '(未設定)', boss = settings.bossNames.join('、') || '(未設定)';
  const text = `あなたは私の業務秘書です。下のLINEトーク履歴を読み、「私がやるべき仕事」を抽出してください。
私の名前: ${me}　／　社長・上長: ${boss}　／　今日: ${ymd(now)}

【ルール】
- 事実と推測を分けること。トークに書かれていないことは書かない。推測した項目は inferred に項目名を入れる。
- 根拠になったメッセージ番号(M12のような番号)を evidence に必ず入れる。根拠のないものは出さない。
- kind: mine=私がやる / delegated=私が他人に依頼 / check=依頼して私の確認が必要 / reply=私の返信が必要 / decision=会議などの決定事項
- status: 完了の連絡があれば done、相手の完了待ちは waiting_other、相手から完了報告があり私が確認する段階は waiting_me
- priority: S=今すぐ A=今日中 B=今週中 C=期限なし。due は日付が分かるときだけ入れる(相対表現は今日を基準に変換)。
- 会議・予定は events に入れる。
- 出力は下の形式のJSONだけ。説明文は不要。

【出力形式】
${SCHEMA}

【LINEトーク履歴】${skipped ? `\n(古い${skipped}件は省略しています)` : ''}
${lines.join('\n')}
`;
  return { text, count: all.length, map, groups: gs.length, skipped };
}

type RawTask = Record<string, unknown>;
export function extractJson(s: string): unknown {
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s); const body = fence ? fence[1] : s;
  const a = body.indexOf('{'), b = body.lastIndexOf('}'); if (a < 0 || b <= a) throw new Error('JSONが見つかりません。Claudeの返事の { から } までを貼り付けてください。');
  try { return JSON.parse(body.slice(a, b + 1)); } catch { throw new Error('JSONの形が壊れています。Claudeに「JSONだけを出し直して」と頼んでください。'); }
}
const KINDS: Kind[] = ['mine', 'delegated', 'check', 'reply', 'decision'];
const STATUSES: Status[] = ['todo', 'doing', 'waiting_other', 'waiting_me', 'done', 'hold'];
const str = (v: unknown) => typeof v === 'string' ? v.trim() : '';

export async function importClaude(text: string, settings: Settings): Promise<{ tasks: number; events: number; noEvidence: number; skipped: number }> {
  const j = extractJson(text) as { tasks?: RawTask[]; events?: RawTask[] };
  if (!j || (!Array.isArray(j.tasks) && !Array.isArray(j.events))) throw new Error('"tasks" も "events" もありません。書き出し画面の形式で返してもらってください。');
  const map = settings.lastExport?.map || {}; const now = Date.now();
  const oldT = new Set((await db.all<Task>('tasks')).map(t => t.id)), oldE = new Set((await db.all<Ev>('events')).map(e => e.id));
  const tasks: Task[] = [], events: Ev[] = []; let noEv = 0, skipped = 0;
  const resolve = async (ev: unknown) => {
    const ids = (Array.isArray(ev) ? ev : []).map(x => map[String(x).trim()]).filter(Boolean);
    const ms = await db.msgsByIds(ids); return { ids: ms.map(m => m.id), group: ms[0]?.group, ts: ms[0]?.ts };
  };
  for (const r of j.tasks || []) {
    const title = str(r.title); if (!title) { skipped++; continue; }
    const kind = KINDS.includes(r.kind as Kind) ? r.kind as Kind : 'mine';
    const st = STATUSES.includes(r.status as Status) ? r.status as Status : 'todo';
    const pr = ['S', 'A', 'B', 'C'].includes(String(r.priority)) ? r.priority as Pri : undefined;
    const due = str(r.due) ? parseYmd(str(r.due).slice(0, 10)) : null;
    const ev = await resolve(r.evidence); if (!ev.ids.length) noEv++;
    const id = 't_' + fnv(`claude|${title}|${r.due}|${ev.ids[0] || ''}`); if (oldT.has(id)) { skipped++; continue; }
    const inferred = (Array.isArray(r.inferred) ? r.inferred : []).filter((x): x is InferKey => ['kind', 'due', 'pri', 'owner', 'status'].includes(String(x)) || x === 'priority').map(x => (x as string) === 'priority' ? 'pri' : x as InferKey);
    const conf = typeof r.confidence === 'number' ? Math.max(0.05, Math.min(0.95, r.confidence)) : 0.5;
    tasks.push({
      id, title: clip(title, 90), kind, status: st, due: due ? due + DAY - 1 : null, owner: str(r.owner) || undefined, requester: str(r.requester) || undefined,
      group: ev.group || 'Claude分析', evidence: ev.ids, state: 'candidate', source: 'claude',
      inferred: [...new Set<InferKey>([...inferred, ...(pr ? [] : [])])], confidence: ev.ids.length ? conf : Math.min(conf, 0.3),
      reasons: [`Claudeの分析${str(r.reason) ? ': ' + str(r.reason) : ''}`, ...(ev.ids.length ? [] : ['根拠のメッセージが見つかりません(要確認)'])], pri: pr, srcTs: ev.ts, createdAt: now, updatedAt: now
    });
  }
  for (const r of j.events || []) {
    const title = str(r.title), s = str(r.start); if (!title || !s) { skipped++; continue; }
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?/.exec(s); if (!m) { skipped++; continue; }
    const allDay = m[4] == null; const start = new Date(+m[1], +m[2] - 1, +m[3], allDay ? 0 : +m[4], allDay ? 0 : +m[5]).getTime();
    const ev = await resolve(r.evidence); const id = 'e_' + fnv(`claude|${title}|${start}`); if (oldE.has(id)) { skipped++; continue; }
    events.push({ id, title: clip(title, 60), start, allDay, group: ev.group, evidence: ev.ids, state: 'candidate', source: 'claude', createdAt: now });
  }
  await db.putMany('tasks', tasks); await db.putMany('events', events);
  return { tasks: tasks.length, events: events.length, noEvidence: noEv, skipped };
}
export const stampOf = fmtFull;

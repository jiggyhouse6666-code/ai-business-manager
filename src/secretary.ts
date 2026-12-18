import type { Task, Ev, Settings } from './types';
import { KIND_LABEL, STATUS_LABEL } from './types';
import { effectivePri, isLongOverdue, isOpen, isOverdue, maybeIncomplete, sortNearest, sortTasks } from './logic';
import { fmtD, fmtDT, eod, sod, DAY, clip } from './util';
import { aliasesOf, sameName } from './extract';
import * as db from './db';

export type AItem = { text: string; sub?: string; taskId?: string; evidence?: string[]; badge?: string };
export type ASection = { head: string; items: AItem[] };
export type Answer = { title: string; sections: ASection[]; note?: string };
export type Ctx = { tasks: Task[]; events: Ev[]; settings: Settings; now: number };

export const PRESET_QUESTIONS = ['今日やるべき仕事は？', '未完了の仕事は？', '誰に連絡する必要がある？', '社長から頼まれたことは？', '会議で決まったことは？', '見落としている仕事はない？', '明日までに必要な準備は？'];

const due = (t: Task) => t.due ? ` ／ 期限 ${t.dueHasTime ? fmtDT(t.due) : fmtD(t.due)}` : '';
const item = (t: Task, now: number): AItem => ({
  text: t.title, taskId: t.id, evidence: t.evidence,
  sub: `${KIND_LABEL[t.kind]}・${STATUS_LABEL[t.status]}${due(t)}${t.requester ? ` ／ 依頼: ${t.requester}` : ''}`,
  badge: effectivePri(t, now)
});
const active = (c: Ctx) => c.tasks.filter(t => t.state === 'active');

export async function ask(q0: string, c: Ctx): Promise<Answer> {
  const q = q0.normalize('NFKC').trim(); const now = c.now;
  const open = active(c).filter(isOpen).filter(t => !isLongOverdue(t, now));
  const noData = !c.tasks.length ? '（まだタスクがありません。「読込」でLINEを読み込み、「タスク」で候補を承認すると、ここに出ます）' : undefined;
  const cands = c.tasks.filter(t => t.state === 'candidate' && t.kind !== 'decision').length;
  const candNote = cands ? `※ 未確認の候補が${cands}件あります。承認していないものは、この答えに入っていません。` : undefined;

  if (/見落|漏れ|抜け|忘れ/.test(q)) {
    const secs: ASection[] = [];
    const late = open.filter(t => isOverdue(t, now)); if (late.length) secs.push({ head: `期限を過ぎている(${late.length}件)`, items: sortTasks(late, now).map(t => item(t, now)) });
    const reply = open.filter(t => t.kind === 'reply' && now - (t.srcTs || 0) > DAY); if (reply.length) secs.push({ head: `1日以上、返信していない(${reply.length}件)`, items: reply.map(t => item(t, now)) });
    const stale = open.filter(t => maybeIncomplete(t, now) && !isOverdue(t, now) && t.kind !== 'reply'); if (stale.length) secs.push({ head: `日が経っても、完了の連絡がない(${stale.length}件)`, items: stale.map(t => item(t, now)) });
    const nodue = open.filter(t => !t.due && (t.kind === 'mine') && now - (t.srcTs || 0) > 3 * DAY); if (nodue.length) secs.push({ head: `期限が決まっていない、自分の仕事(${nodue.length}件)`, items: nodue.map(t => item(t, now)) });
    const cs = c.tasks.filter(t => t.state === 'candidate' && t.kind !== 'decision'); if (cs.length) secs.push({ head: `まだ確認していない候補(${cs.length}件)`, items: cs.slice(0, 10).map(t => ({ ...item(t, now), badge: '候補' })) });
    return { title: '見落としの確認', sections: secs, note: secs.length ? '元のLINEが根拠です。タップして確認してください。' : '見落としはありませんでした。' + (noData ? ' ' + noData : '') };
  }
  if (/明日|準備/.test(q)) {
    const tm = sod(now) + DAY, tmEnd = eod(tm);
    const ts = open.filter(t => t.due && t.due <= tmEnd).sort((a, b) => a.due! - b.due!);
    const es = sortNearest(c.events.filter(e => (e.state === 'active' || e.state === 'candidate') && e.start >= tm && e.start <= tmEnd), now, e => e.start, e => e.allDay);
    const secs: ASection[] = [];
    if (es.length) secs.push({ head: '明日の予定', items: es.map(e => ({ text: (e.state === 'candidate' ? '【候補】' : '') + e.title, sub: e.allDay ? '終日' : fmtDT(e.start), evidence: e.evidence })) });
    secs.push({ head: '明日まで(期限切れも含む)の仕事', items: ts.map(t => item(t, now)) });
    return { title: '明日までに必要な準備', sections: secs, note: ts.length || es.length ? candNote : '明日までの期限の仕事・予定は見つかりませんでした。' + (candNote ? ' ' + candNote : '') };
  }
  if (/誰|連絡|返信|フォロー/.test(q) && !/社長.*頼/.test(q)) {
    const by = new Map<string, Task[]>();
    const push = (who: string, t: Task) => { const a = by.get(who) || []; a.push(t); by.set(who, a); };
    for (const t of open) {
      if (t.kind === 'reply' && t.requester) push(t.requester, t);
      else if ((t.kind === 'delegated' || t.kind === 'check') && t.status === 'waiting_other') push(t.owner || '(相手不明)', t);
      else if ((t.kind === 'delegated' || t.kind === 'check') && t.status === 'waiting_me') push(t.owner || '(相手不明)', t);
    }
    const secs: ASection[] = [...by.entries()].map(([who, ts]) => ({ head: `${who}さん`, items: ts.map(t => ({ ...item(t, now), sub: (t.kind === 'reply' ? '返信が必要' : t.status === 'waiting_me' ? '完了の連絡あり → 確認する' : '依頼の進み具合を確認する') + due(t) })) }));
    return { title: '連絡が必要な人', sections: secs, note: secs.length ? candNote : '連絡が必要な人は見つかりませんでした。' + (candNote ? ' ' + candNote : '') };
  }
  const who = (() => {
    if (/社長|上長|ボス/.test(q)) return { label: '社長', test: (r: string) => sameName(r, c.settings.bossNames) };
    const names = [...new Set(c.tasks.map(t => t.requester).filter((x): x is string => !!x))];
    const f = names.find(n => aliasesOf(n).some(a => q.includes(a)));
    return f ? { label: f, test: (r: string) => r === f } : null;
  })();
  if (who && /頼|依頼|言われ|指示|お願い/.test(q)) {
    const ts = open.filter(t => t.kind === 'mine' && t.requester && who.test(t.requester));
    if (who.label === '社長' && !c.settings.bossNames.length) return { title: '社長からの依頼', sections: [], note: '「設定」で社長(上長)の名前を登録すると、答えられます。' };
    return { title: `${who.label}から頼まれたこと`, sections: [{ head: `未完了(${ts.length}件)`, items: sortTasks(ts, now).map(t => item(t, now)) }], note: ts.length ? candNote : `${who.label}から頼まれた未完了の仕事はありません。` + (candNote ? ' ' + candNote : '') };
  }
  // 日付つき・予定としての質問（「12/16の会議」「明日の予定」など）は、予定(会議)から探す
  const dm = q.match(/(\d{1,2})\s*[\/月]\s*(\d{1,2})/);
  if (/会議|ミーティング|打ち合わせ|打合せ|予定|スケジュール|いつ/.test(q) && !/決定|決まっ|議事/.test(q) && (dm || /今日|本日|明日|あした|今週|予定|いつ/.test(q) || /会議|ミーティング/.test(q))) {
    const evs = c.events.filter(e => e.state === 'active' || e.state === 'candidate');
    let from = sod(now), to = sod(now) + 14 * DAY, label = 'これから2週間';
    if (dm) { const y = new Date(now).getFullYear(); const d0 = new Date(y, Number(dm[1]) - 1, Number(dm[2])).getTime(); from = sod(d0); to = eod(d0); label = `${dm[1]}/${dm[2]}`; }
    else if (/今日|本日/.test(q)) { from = sod(now); to = eod(now); label = '今日'; }
    else if (/明日|あした/.test(q)) { from = sod(now) + DAY; to = eod(from); label = '明日'; }
    const hit = sortNearest(evs.filter(e => e.start >= from && e.start <= to), now, e => e.start, e => e.allDay);
    if (hit.length || dm || /今日|本日|明日|あした|予定|スケジュール|いつ/.test(q)) {
      const items: AItem[] = hit.map(e => ({ text: (e.state === 'candidate' ? '【候補】' : '') + e.title, sub: e.allDay ? fmtD(e.start) + ' 終日' : fmtDT(e.start), evidence: e.evidence }));
      const secs: ASection[] = [{ head: `${label}の予定・会議(${items.length}件)`, items }];
      let note: string | undefined = items.length ? '元のLINEが根拠です。タップして確認してください。' : `${label}の予定・会議は、読み込んだLINEの中に見つかりませんでした。`;
      if (!items.length) {
        const kw = await db.searchMsgs(dm ? `${dm[1]}/${dm[2]}` : '会議', 8);
        if (kw.length) { secs.push({ head: `LINEで、それらしい書き込み(${kw.length}件)`, items: kw.map(m => ({ text: clip(m.text, 120), sub: `${fmtDT(m.ts)} ${m.sender} ／ ${m.group}`, evidence: [m.id] })) }); note = `予定として登録されたものは見つかりませんでした。近い書き込みを下に出しています。`; }
      }
      return { title: `${label}の予定`, sections: secs, note };
    }
  }
  if (/会議|決定|決まっ|議事|ミーティング/.test(q)) {
    const ds = c.tasks.filter(t => t.kind === 'decision' && t.state === 'active').sort((a, b) => (b.srcTs || 0) - (a.srcTs || 0));
    const dc = c.tasks.filter(t => t.kind === 'decision' && t.state === 'candidate').length;
    return { title: '会議で決まったこと', sections: [{ head: `決定事項(${ds.length}件)`, items: ds.map(t => ({ text: t.title, taskId: t.id, evidence: t.evidence, sub: `${t.srcTs ? fmtD(t.srcTs) : ''} ${t.requester || ''}` })) }], note: dc ? `未確認の決定事項の候補が${dc}件あります(タスク画面の「候補」で承認)。` : ds.length ? undefined : '決定事項はまだありません。' };
  }
  if (/今日|本日|きょう/.test(q)) {
    const ts = sortTasks(open.filter(t => { const p = effectivePri(t, now); return p === 'S' || p === 'A'; }), now);
    const es = sortNearest(c.events.filter(e => (e.state === 'active' || e.state === 'candidate') && e.start >= sod(now) && e.start <= eod(now)), now, e => e.start, e => e.allDay);
    const secs: ASection[] = [];
    if (es.length) secs.push({ head: '今日の予定', items: es.map(e => ({ text: (e.state === 'candidate' ? '【候補】' : '') + e.title, sub: e.allDay ? '終日' : fmtDT(e.start), evidence: e.evidence })) });
    const s = ts.filter(t => effectivePri(t, now) === 'S'), a = ts.filter(t => effectivePri(t, now) === 'A');
    if (s.length) secs.push({ head: `今すぐ(${s.length}件)`, items: s.map(t => item(t, now)) });
    if (a.length) secs.push({ head: `今日・明日が期限(${a.length}件)`, items: a.map(t => item(t, now)) });
    return { title: '今日やるべき仕事', sections: secs, note: ts.length || es.length ? candNote : '今日やるべき仕事は見つかりませんでした。' + (noData ? ' ' + noData : candNote ? ' ' + candNote : '') };
  }
  if (/未完了|残って|やり残|終わってない|まだ|全部|一覧/.test(q)) {
    const order: (keyof typeof STATUS_LABEL)[] = ['todo', 'doing', 'waiting_me', 'waiting_other'];
    const secs: ASection[] = order.map(s => ({ head: `${STATUS_LABEL[s]}`, items: sortTasks(open.filter(t => t.status === s), now).map(t => item(t, now)) })).filter(x => x.items.length).map(x => ({ ...x, head: `${x.head}(${x.items.length}件)` }));
    return { title: `未完了の仕事(${open.length}件)`, sections: secs, note: open.length ? candNote : '未完了の仕事はありません。' + (noData ? ' ' + noData : candNote ? ' ' + candNote : '') };
  }
  // 上のどれでもない: タスクとLINEを言葉で探す
  const words = q.replace(/[？?。、！!]/g, ' ').split(/\s+/).filter(w => w.length >= 2 && !/^(は|を|に|の|が|で|と|も)$/.test(w));
  const key = words.join(' ');
  const hitT = key ? c.tasks.filter(t => t.state !== 'rejected' && words.every(w => (t.title + (t.requester || '') + (t.owner || '') + (t.note || '')).includes(w))).slice(0, 15) : [];
  const hitM = key ? await db.searchMsgs(key, 12) : [];
  const secs: ASection[] = [];
  if (hitT.length) secs.push({ head: `タスク(${hitT.length}件)`, items: hitT.map(t => item(t, now)) });
  if (hitM.length) secs.push({ head: `LINEのメッセージ(${hitM.length}件)`, items: hitM.map(m => ({ text: clip(m.text, 120), sub: `${fmtDT(m.ts)} ${m.sender} ／ ${m.group}`, evidence: [m.id] })) });
  return { title: `「${q0}」の検索`, sections: secs, note: secs.length ? '決まった質問以外は、言葉でタスクとLINEを探しています。' : `「${key || q0}」に合うものは見つかりませんでした。上の質問ボタンも試してください。` };
}

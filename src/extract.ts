import type { Msg, Task, Ev, Kind, Status, InferKey } from './types';
import { fnv, clip, sod, DAY } from './util';
import { parseDue } from './dates';
import type { DueHit } from './dates';

export type ExSettings = { myNames: string[]; bossNames: string[] };
const norm = (s: string) => s.normalize('NFKC').trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const STRONG = /(してください|して下さい|してくださ|していただ|して頂|してもらえ|してもらい|してくれ|お願い(?:します|致します|いたします|できますか|できますでしょうか|できる|できれば|したい|したく|いたしたく|がある|があり|です|ね|！|!|。|$)|おねがい|頼(?:む|みます|みたい|んだ|んで|めますか)|(?:対応|確認|連絡|返信|返事|提出|送付|共有|手配|準備|作成|修正|報告|調整|検討|依頼|予約|発注|納品|請求|入金|訪問|電話|相談|変更|更新|登録|回収|チェック|承認|用意|整理|手続き)(?:を)?(?:お願い|して|しておいて|しといて|頼む|ください|よろしく|進めて|いただ|頂)|送って|送付して|(?:やって|やっ)(?:おいて|といて|ください|ね|くれ)|しといて|しておいて|進めて(?:ください|おいて|ね|くれ)|ください[。！!ね]?$|くださいね|くださると|いただけ|頂け)/;
const WEAK = /(よろしく|宜しく)/;
const PAST_REQ = /お願い(?:しました|してます|していた|してい|済|され)/;
const THANKS = /(ありがとう|ありがとうございま)/;
const URGENT = /(至急|急ぎ|緊急|今すぐ|大至急|ASAP|asap|すぐに|早急|なるはや|なるべく早く|できるだけ早く)/;
const DONE_RE = /(完了|済み|済です|済んだ|終わりました|終わった|終了しました|できました|出来ました|やっておきました|しておきました|送信しました|アップしました|対応済|(?:送り|送付し|提出し|共有し|やり|対応し|確認し|連絡し|手配し|作成し|修正し|返信し|報告し|発注し|納品し|入金し|予約し|準備し|完成し|設定し|更新し|登録し|対応いた|送付いた|提出いた|報告いた)(?:ました|たよ|た[。！!]?$|致しました|いたしました))/;
const ACK_RE = /(了解|りょうかい|承知|かしこまりました|わかりました|分かりました|やります|対応します|進めます|確認します|送ります|連絡します|手配します|やっておきます|お任せください)/;
const QUESTION = /([？?]|でしょうか|ですか[。]?$|ますか[。]?$|いかがですか|いかがでしょう|どうですか|どうでしょう|ご確認ください|教えて(?:ください|ほしい|もらえ|いただ)|お返事|ご返信|返信(?:お願い|ください)|ご回答|回答(?:お願い|ください)|可能でしょうか|可能ですか|大丈夫ですか|問題ないですか)/;
const DECISION = /(決定(?:しました|です|事項|とします)?|決まりました|決まった|決めました|で確定|確定(?:です|しました)|で進めます|で行きます|でいきます|で行きましょう|でいきましょう|ということで|という方針|合意|承認されました|となりました|ことになりました|に変更になりました)/;
const MEET = /(会議|ミーティング|MTG|mtg|打ち合わせ|打合せ|議事|定例|朝礼|商談|面談|ミーティ)/;
const EVENT_W = /(会議|ミーティング|MTG|mtg|打ち合わせ|打合せ|定例|商談|面談|面接|イベント|研修|説明会|ランチ|会食|飲み会|撮影|開催|セミナー|オープン|納品日)/;
const DEADLINE = /(締切|〆切|しめきり|期限|締め切り|〆|納期|までに(?:必要|提出|送付|ご提出|完了|お願い))/;
const SELFMEMO = /(やらなきゃ|やらないと|しなきゃ|しないと|忘れずに|忘れないように|TODO|todo|リマインド)/;
const CHECK_RE = /(確認|報告|提出|納品|共有|チェック|回答|返信|連絡|送付|送って)/;
const ALLCALL = /(各位|みなさん|皆さん|皆様|みなさま|全員|@All|@all|@全員)/;
const GENERIC = new Set(['お願い', '確認', '対応', '連絡', '返信', '返事', '提出', '送付', '共有', '手配', '準備', '作成', '修正', '報告', '調整', '検討', '依頼', '予約', '発注', '納品', '請求', '入金', '訪問', '電話', '相談', '変更', '更新', '登録', '回収', '承認', '用意', '整理', '手続', '至急', '急ぎ', '今日', '明日', '明後日', '今週', '来週', '本日', '週末', '今回', '以下', '内容', '件']);

export function aliasesOf(name: string): string[] {
  const n = norm(name).replace(/[(（].*?[)）]/g, '').trim(); if (!n) return [];
  const set = new Set<string>([n]);
  n.split(/[\s・･]+/).filter(x => x.length >= 2).forEach(x => set.add(x));
  if (!/\s/.test(n) && n.length >= 4) { set.add(n.slice(0, 2)); set.add(n.slice(-2)); }
  return [...set];
}
export function sameName(sender: string, names: string[]): boolean {
  const s = norm(sender).replace(/[\s・･]/g, ''); if (!s) return false;
  return names.some(x => { const n = norm(x).replace(/[\s・･]/g, ''); return n && (n === s || (n.length >= 2 && s.length >= 2 && (s.includes(n) || n.includes(s)))); });
}
const reCache = new Map<string, RegExp>();
function mentionRe(a: string) {
  let r = reCache.get(a);
  if (!r) { const e = esc(a); r = new RegExp(`@${e}|${e}(?:さん|くん|君|ちゃん|様|氏|殿|先輩|さま)|^${e}[、,:：\\s]`, 'm'); reCache.set(a, r); }
  return r;
}
function mentioned(text: string, al: string[]): boolean {
  const t = norm(text);
  return al.some(a => t.includes(a) && mentionRe(a).test(t));
}
function sentencesOf(text: string): string[] {
  const t = text.replace(/([。！!？?])/g, '$1\n').replace(/([①②③④⑤⑥⑦⑧⑨⑩])/g, '\n$1');
  const raw = t.split(/\n+/).map(s => s.replace(/^[\s・\-*●■▪◆◇□☑✔✅0-9.)）①②③④⑤⑥⑦⑧⑨⑩]+/, '').trim()).filter(s => s.length >= 2);
  const out: string[] = [];
  for (const s of raw) { if (out.length && isTail(s)) out[out.length - 1] += ' ' + s; else out.push(s); }
  return out;
}
const topicTokens = (title: string, strip: string[]) => {
  let t = title; for (const a of strip) if (a.length >= 2) t = t.split(a).join(' ');
  return (t.match(/[一-龥ァ-ヴー]{2,}/g) || []).filter(w => !GENERIC.has(w));
};
const entityTokens = (title: string): string[] => title.normalize('NFKC').match(/[A-Za-z0-9]+(?:社|様|店|商事|工業)/g) || [];
// 「お願いします」だけ・「今日中でお願いします」だけの文は、直前の文にくっつける
const isTail = (s: string) => {
  const r = s.replace(/(今日中|本日中|明日|明後日|今週中|来週|[月火水木金土日]曜日?|\d+[\/月]\d+日?|まで|までに|中|で|に|は|も|\s)/g, '');
  return r.length <= 10 && /^(お願い|よろしく|宜しく|おねがい|頼|ください)/.test(r);
};
const BULLET = /^\s*(?:[①②③④⑤⑥⑦⑧⑨⑩]|[0-9０-９]+[.)）]|[・●■▪◆◇□\-*])\s*(.+)$/;
const HEADER_W = /(以下|下記|次の|左記|こちら|添付|下の)/;

type Ctx = { msgs: Msg[]; me: string[]; boss: string[]; meAl: string[]; senders: string[]; oneToOne: boolean; now: number; group: string };

export function extractGroup(msgs0: Msg[], S: ExSettings, now: number, group: string): { tasks: Task[]; events: Ev[] } {
  const msgs = msgs0.filter(m => !m.sys || false).length ? msgs0 : msgs0;
  const real = msgs.filter(m => !m.sys);
  const senders = [...new Set(real.map(m => m.sender))];
  const me = S.myNames.map(norm).filter(Boolean);
  const C: Ctx = { msgs, me, boss: S.bossNames.map(norm).filter(Boolean), meAl: me.flatMap(aliasesOf), senders, oneToOne: senders.length <= 2, now, group };
  const isMe = (s: string) => sameName(s, C.me);
  const isBoss = (s: string) => sameName(s, C.boss);
  const others = senders.filter(s => !isMe(s));
  const alMap = new Map(others.map(s => [s, aliasesOf(s)]));
  const tasks = new Map<string, Task>(), events = new Map<string, Ev>();
  const demo = msgs.some(m => m.demo) || undefined;
  const meLabel = S.myNames[0] || '自分';
  const stripAl = [...C.meAl, ...C.boss.flatMap(aliasesOf), ...others.flatMap(o => alMap.get(o) || [])];

  // ---- 事前計算(大きなトークでも速くするため)
  const N = msgs.length;
  const meF = msgs.map(m => !m.sys && isMe(m.sender));
  const nt = msgs.map(m => (m.sys ? '' : m.text.normalize('NFKC')));
  const doneF = msgs.map((m, j) => !m.sys && DONE_RE.test(m.text) && nt[j] !== '');
  const ackF = msgs.map(m => !m.sys && ACK_RE.test(m.text));
  const realCnt: number[] = new Array(N + 1).fill(0); for (let j = 0; j < N; j++) realCnt[j + 1] = realCnt[j] + (msgs[j].sys ? 0 : 1);
  const idxOf = (f: (j: number) => boolean) => { const r: number[] = []; for (let j = 0; j < N; j++) if (f(j)) r.push(j); return r; };
  const lists = { doneMe: idxOf(j => doneF[j] && meF[j]), doneOther: idxOf(j => doneF[j] && !meF[j]), ackMe: idxOf(j => ackF[j] && meF[j]), ackOther: idxOf(j => ackF[j] && !meF[j]) };
  const nextMe: number[] = new Array(N).fill(-1); { let nx = -1; for (let j = N - 1; j >= 0; j--) { nextMe[j] = nx; if (meF[j]) nx = j; } }
  const lower = (arr: number[], v: number) => { let lo = 0, hi = arr.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] <= v) lo = mid + 1; else hi = mid; } return lo; };

  const doneAfter = (i: number, by: 'me' | 'other', title: string, ack = false) => {
    const toks = topicTokens(title, stripAl); const ent = entityTokens(title);
    const arr = ack ? (by === 'me' ? lists.ackMe : lists.ackOther) : (by === 'me' ? lists.doneMe : lists.doneOther);
    const base = msgs[i];
    for (let k = lower(arr, i); k < arr.length; k++) {
      const j = arr[k]; const m = msgs[j]; if (m.ts - base.ts > 14 * DAY) break;
      const near = realCnt[j + 1] - realCnt[i + 1];
      const t = nt[j];
      const entOk = ent.every(e => t.includes(e));
      const topical = entOk && (toks.length ? toks.some(w => m.text.includes(w)) : false);
      const entConflict = (t.match(/[A-Za-z0-9]+(?:社|様|店|商事|工業)/g) || []).some(e => !ent.includes(e));
      if (topical || (near <= 3 && !entConflict)) return m;
    }
    return null;
  };
  const repliedByMe = (i: number) => { const j = nextMe[i]; return j >= 0 && msgs[j].ts - msgs[i].ts <= 12 * 3600e3; };
  let curToMe = false;   // いま見ている発言が、あなた宛(メンション)かどうか
  const addTask = (m: Msg, idx: number, kind: Kind, title: string, o: { conf: number; reasons: string[]; due?: DueHit | null; urgent?: boolean; owner?: string; requester?: string; status?: Status; infer?: InferKey[]; ev?: string[] }) => {
    const id = 't_' + fnv(`${group}|${m.id}|${kind}|${idx}`);
    if (tasks.has(id)) return;
    const inferred: InferKey[] = ['kind', 'pri', ...(o.infer || [])]; if (o.owner) inferred.push('owner'); if (o.due) inferred.push('due');
    tasks.set(id, {
      id, title: clip(title, 90), kind, status: o.status || 'todo', urgent: o.urgent || undefined,
      due: o.due ? o.due.ts : null, dueHasTime: o.due?.hasTime || undefined, owner: o.owner, requester: o.requester, group,
      toMe: curToMe || undefined, evidence: o.ev || [m.id], state: 'candidate', source: 'rule', inferred: [...new Set(inferred)],
      confidence: Math.max(0.05, Math.min(0.95, o.conf)), reasons: o.reasons, srcTs: m.ts, createdAt: now, updatedAt: now, demo
    });
  };

  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i]; if (m.sys || !m.text.trim()) continue;
    const mine = isMe(m.sender), boss = isBoss(m.sender);
    const sents = sentencesOf(m.text);
    const textAll = m.text;
    const mentionsMe = C.meAl.length ? mentioned(textAll, C.meAl) : false;
    curToMe = mentionsMe && !mine;
    const mentionedOthers = others.filter(o => o !== m.sender && mentioned(textAll, alMap.get(o) || []));
    const all = ALLCALL.test(textAll);
    const header = /(決定事項|議事録|会議メモ|議事メモ)/.test(textAll);
    let inDecisionList = false;

    const items = m.text.split('\n').map(l => BULLET.exec(l)?.[1].trim()).filter((x): x is string => !!x);
    const hasHeader = items.length > 0 && sents.some(x => STRONG.test(x) && HEADER_W.test(x));
    const units: { s: string; si: number; force: boolean }[] = [];
    sents.forEach((s, si) => {
      if (hasHeader) {
        if (STRONG.test(s) && HEADER_W.test(s)) { items.forEach((it, k) => units.push({ s: it, si: 50 + k, force: true })); return; }
        if (items.some(it => s === it || s.startsWith(it))) return;
      }
      units.push({ s, si, force: false });
    });
    const sz0 = tasks.size;
    units.forEach(({ s, si, force }) => {
      const needDue = force || STRONG.test(s) || WEAK.test(s) || DEADLINE.test(s) || EVENT_W.test(s) || DECISION.test(s) || QUESTION.test(s) || inDecisionList;
      const due = needDue ? (parseDue(s, m.ts) || (sents.length <= 3 ? parseDue(textAll, m.ts) : null)) : null;
      const urgent = URGENT.test(s) || URGENT.test(textAll) && sents.length <= 2;
      const closing = /^(どうぞ|何卒|引き続き)?(よろしく|宜しく)お願い(いたし|致し)?(ます|します)[！!。\s]*$/.test(s.trim());   // 文末のあいさつだけの文は仕事にしない
      let strong = !closing && (force || (STRONG.test(s) && !PAST_REQ.test(s)));
      let weak = !closing && !strong && WEAK.test(s) && !THANKS.test(s);
      let title = s;
      if (strong && s.length <= 9 && /^(お願い|よろしく|宜しく|おねがい)/.test(s)) {   // 「お願いします」だけのとき: 直前の文を足す
        const prev = si > 0 ? sents[si - 1] : (() => { const pm = msgs[i - 1]; return pm && !pm.sys && pm.sender === m.sender && m.ts - pm.ts < 180e3 ? sentencesOf(pm.text).slice(-1)[0] : ''; })();
        if (prev) title = prev + ' ' + s;
      }
      // --- 決定事項
      if (header && /(決定事項|議事録|会議メモ|議事メモ)/.test(s)) { inDecisionList = true; return; }
      const near = DECISION.test(s) && msgs.slice(Math.max(0, i - 6), i + 1).some(x => !x.sys && MEET.test(x.text) && m.ts - x.ts < 6 * 3600e3);
      if (inDecisionList || (DECISION.test(s) && (near || MEET.test(s) || boss))) {
        if (!(strong && !inDecisionList)) {
          addTask(m, si, 'decision', s, { conf: inDecisionList ? 0.65 : near || MEET.test(s) ? 0.55 : 0.4, reasons: [inDecisionList ? '「決定事項」の見出しの下の行' : '決定を表す語(「決定」「決まりました」など)', ...(near ? ['近くに会議の話題あり'] : [])], due, requester: m.sender });
          return;
        }
      }
      // --- 予定
      if (EVENT_W.test(s) && due) {
        const key = `${group}|${new Date(due.ts).toDateString()}|${s.replace(/\s/g, '').slice(0, 12)}`;
        const id = 'e_' + fnv(key);
        if (!events.has(id)) {
          const st = due.hasTime ? due.ts : sod(due.ts);
          events.set(id, { id, title: clip(s, 60), start: st, allDay: !due.hasTime, group, evidence: [m.id], state: 'candidate', source: 'rule', createdAt: now, demo });
        }
      }
      // --- 依頼(自分 → 他人)
      if (mine && (strong || (weak && due))) {
        let tgt = mentionedOthers.length ? mentionedOthers : (C.oneToOne ? others.slice(0, 1) : []);
        const kind: Kind = CHECK_RE.test(s) ? 'check' : 'delegated';
        let st: Status = 'waiting_other'; const infer: InferKey[] = ['status'];
        const dn = doneAfter(i, 'other', title);
        const reasons = ['あなたが送った依頼表現', tgt.length ? `宛先: ${tgt.join('・')}` : '宛先は不明'];
        let ev = [m.id];
        if (dn) { st = 'waiting_me'; ev = [m.id, dn.id]; reasons.push('相手から完了らしき連絡あり → 自分の確認待ち(推測)'); }
        else if (doneAfter(i, 'other', title, true)) { reasons.push('相手が了解の返事をしています'); }
        addTask(m, si, kind, title, { conf: 0.5 + (tgt.length ? 0.2 : 0) + (due ? 0.1 : 0) + (strong ? 0.1 : -0.1), reasons, due, urgent, owner: tgt.join('・') || undefined, requester: m.sender, status: st, infer, ev });
        return;
      }
      // --- 自分宛メモ
      if (mine && SELFMEMO.test(s)) {
        const dn = doneAfter(i, 'me', title);
        addTask(m, si, 'mine', title, { conf: 0.5, reasons: ['あなた自身のメモ表現(「やらなきゃ」など)'], due, urgent, owner: meLabel, requester: meLabel, status: dn ? 'done' : 'todo', infer: dn ? ['status'] : [], ev: dn ? [m.id, dn.id] : [m.id] });
        return;
      }
      if (mine) return;
      // --- 依頼(他人 → 自分)
      const target: 'me' | 'other' | 'unknown' = mentionsMe ? 'me' : mentionedOthers.length ? 'other' : 'unknown';
      if (strong || (weak && due) || (DEADLINE.test(s) && due && !weak && !strong)) {
        if (target === 'other') return;
        let conf = strong ? 0.5 : weak ? 0.3 : 0.4; const reasons: string[] = [strong ? '依頼表現(「お願いします」「してください」など)' : weak ? '「よろしく」+期限' : '締切・期限の語'];
        if (target === 'me') { conf += 0.25; reasons.push('あなたの名前が出ている'); }
        else if (C.oneToOne) { conf += 0.2; reasons.push('1対1のトーク(宛先はあなたと推測)'); }
        else if (all) { conf += 0.05; reasons.push('全体宛て(各位・みなさん)'); }
        else { conf -= 0.1; reasons.push('宛先が書かれていません(推測)'); }
        if (boss) { conf += 0.1; reasons.push('社長・上長からの依頼'); }
        if (due) { conf += 0.05; reasons.push(`期限らしき語「${due.matched}」`); }
        if (urgent) { conf += 0.05; reasons.push('急ぎの語あり'); }
        let st: Status = 'todo'; const infer: InferKey[] = []; let ev = [m.id];
        const dn = doneAfter(i, 'me', title);
        if (dn) { st = 'done'; infer.push('status'); ev = [m.id, dn.id]; reasons.push('あなたが完了らしき返信をしています(推測)'); }
        else { const ak = doneAfter(i, 'me', title, true); if (ak) { st = 'doing'; infer.push('status'); ev = [m.id, ak.id]; reasons.push('あなたが了解の返事をしています'); } }
        addTask(m, si, 'mine', title, { conf, reasons, due, urgent, owner: meLabel, requester: m.sender, status: st, infer, ev });
        return;
      }
      // --- 返信が必要
      if (QUESTION.test(s) && (target === 'me' || C.oneToOne || (boss && target === 'unknown')) && !repliedByMe(i)) {
        let conf = 0.45 + (target === 'me' ? 0.25 : 0) + (C.oneToOne ? 0.15 : 0) + (boss ? 0.1 : 0);
        const reasons = ['質問・確認の表現', '12時間以内にあなたの返信が見つかりません'];
        addTask(m, si, 'reply', '返信: ' + s, { conf, reasons, due, urgent, owner: meLabel, requester: m.sender, ev: [m.id] });
      }
    });
    // --- メンションされたのに、依頼の語がなくて何も上がらなかった発言: 「要返信」として上げる(すでに自分が返信していれば出さない)
    if (!mine && mentionsMe && tasks.size === sz0 && !repliedByMe(i)) {
      const first = sents[0] || textAll.trim();
      if (!(THANKS.test(textAll) && !QUESTION.test(textAll)) && first.length >= 2) {
        const mdue = parseDue(textAll, m.ts);
        let conf = 0.45 + (boss ? 0.1 : 0) + (mdue ? 0.05 : 0);
        addTask(m, 90, 'reply', 'メンション: ' + first, { conf, reasons: ['あなたの名前でメンションされています(依頼の語はなし)', '12時間以内にあなたの返信が見つかりません'], due: mdue, urgent: URGENT.test(textAll) || undefined, owner: meLabel, requester: m.sender, ev: [m.id] });
      }
    }
  }
  return { tasks: [...tasks.values()], events: [...events.values()] };
}

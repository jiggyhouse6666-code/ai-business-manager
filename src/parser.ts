import type { Msg } from './types';
import { fnv } from './util';

export type ParsedMsg = { ts: number; sender: string; text: string; sys: boolean; ord: number };
export type ParsedFile = { fileName: string; group: string; msgs: ParsedMsg[]; warnings: string[] };

const DATE_RE = /^(\d{4})[\/.\-年](\d{1,2})[\/.\-月](\d{1,2})日?(?:\s*[(（]?\s*(?:[月火水木金土日]|(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*)(?:曜日?)?\s*[)）]?)?\s*$/;
const MSG_TAB = /^(午前|午後|AM|PM|am|pm)?\s*(\d{1,2}):(\d{2})\s*(AM|PM|am|pm)?\t(.*)$/;
const MSG_LOOSE = /^(午前|午後|AM|PM|am|pm)?\s*(\d{1,2}):(\d{2})\s*(AM|PM|am|pm)?(?:[ ,　]+)(.*)$/;
const INLINE = /^(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})(?:\s*[(（][^)）]*[)）])?\s+(午前|午後)?\s*(\d{1,2}):(\d{2})[\t ,]+(.*)$/;
const MEDIA = /^\[(スタンプ|写真|動画|ボイスメッセージ|ファイル|アルバム|位置情報|連絡先|ノート|投票|ギフト|ミュージック|Sticker|Photo|Video|Voice message|File)\]$|^(☎|📞)|メッセージの送信を取り消しました|^通話時間|^(不在着信|キャンセルされた通話|応答なし)/;
const SYS_LINE = /(が|を)(参加|退出|退会|招待|追加|変更|削除|ブロック)|グループ|アナウンス|ノートを|アルバムを|メンバー|を作成しました|にしました$|設定しました/;

function toTs(y: number, mo: number, d: number, h: number, mi: number, ap?: string) {
  if (ap && /^(午後|pm)$/i.test(ap) && h < 12) h += 12;
  if (ap && /^(午前|am)$/i.test(ap) && h === 12) h = 0;
  return new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
}
export function guessGroup(lines: string[], fileName: string): string {
  for (const l of lines.slice(0, 6)) {
    const m = /^\[LINE\]\s*(.+?)(?:とのトーク履歴|のトーク履歴)\s*$/.exec(l.trim()) || /^Chat history (?:with|in)\s+(.+)$/i.exec(l.trim());
    if (m) return m[1].trim();
  }
  const n = fileName.replace(/\.(txt|csv)$/i, '').replace(/^\[LINE\]\s*/, '').replace(/(?:とのトーク履歴|のトーク履歴)\s*$/, '').replace(/\s*\(\d+\)\s*$/, '').trim();
  return n || 'LINEトーク';
}

export function parseLine(raw: string, fileName: string): ParsedFile {
  const text = raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const warnings: string[] = [];
  const group = guessGroup(lines, fileName);
  const tabMode = lines.some(l => MSG_TAB.test(l));
  const rx = tabMode ? MSG_TAB : MSG_LOOSE;
  const out: ParsedMsg[] = [];
  let date: { y: number; mo: number; d: number } | null = null;
  const st: { cur: ParsedMsg | null; inQuote: boolean } = { cur: null, inQuote: false };
  let ord = 0, noDate = 0, looseGuess = 0;

  const startMsg = (ts: number, rest: string) => {
    let sender = '', body = '', sys = false;
    const ti = rest.indexOf('\t');
    if (ti >= 0) { sender = rest.slice(0, ti).trim(); body = rest.slice(ti + 1); }
    else if (tabMode) { sender = ''; body = rest.trim(); sys = true; }   // 入退室などのシステム行
    else {
      const sp = /^(\S+?)(?:\s*[:：]\s*|[ 　]+)(.+)$/.exec(rest.trim());
      if (sp) { sender = sp[1]; body = sp[2]; looseGuess++; } else { body = rest.trim(); sys = true; }
    }
    if (!sys && !body.trim()) body = '';
    let inq = false;
    if (body.startsWith('"') && (body.length === 1 || !body.endsWith('"') || body === '"')) { inq = true; }
    if (!sys && MEDIA.test(body.trim())) sys = true;
    if (sys && !sender) sender = 'システム';
    st.cur = { ts, sender, text: body, sys, ord: ord++ };
    out.push(st.cur); st.inQuote = inq;
  };
  const finish = () => {
    for (const m of out) {
      let t = m.text.replace(/\s+$/, '');
      if (t.startsWith('"')) { t = t.replace(/^"/, '').replace(/"$/, '').replace(/""/g, '"'); }
      m.text = t.replace(/\s+$/, '');
    }
  };

  let prevBlank = true, lastDate = 0;
  for (const line of lines) {
    const wasBlank = prevBlank; prevBlank = line.trim() === '';
    if (st.inQuote && st.cur) {
      st.cur.text += '\n' + line;
      if (line.endsWith('"')) st.inQuote = false;
      continue;
    }
    const dm = DATE_RE.exec(line.trim());
    // 日付の見出しは「空行のあと」かつ「それまでより後の日付」だけ。メッセージ本文(ノート等)の中の日付行で途切れないように
    if (dm) { const dt = new Date(+dm[1], +dm[2] - 1, +dm[3]).getTime();
      if (!st.cur || (wasBlank && dt >= lastDate) || (wasBlank && !tabMode)) { date = { y: +dm[1], mo: +dm[2], d: +dm[3] }; lastDate = dt; st.cur = null; continue; } }
    const im = tabMode ? null : INLINE.exec(line);
    if (im) { startMsg(toTs(+im[1], +im[2], +im[3], +im[5], +im[6], im[4]), im[7]); continue; }
    const mm = rx.exec(line);
    if (mm && date) { startMsg(toTs(date.y, date.mo, date.d, +mm[2], +mm[3], mm[1] || mm[4]), mm[5]); continue; }
    if (mm && !date) { noDate++; continue; }
    if (st.cur) { if (line.trim() !== '' || st.cur.text) st.cur.text += '\n' + line; }
  }
  finish();
  // 本文なしの入退室行などを整理
  for (const m of out) if (!m.sys && SYS_LINE.test(m.text) && m.text.length < 40 && !tabMode) m.sys = true;
  const real = out.filter(m => !m.sys).length;
  if (!out.length) warnings.push('メッセージを1件も読み取れませんでした。LINEの「トーク履歴を送信」で書き出したTXTか確認してください。');
  if (noDate) warnings.push(`日付の見出しより前の${noDate}行は読み飛ばしました。`);
  if (!tabMode && looseGuess > 0) warnings.push('タブ区切りではない形式です。送信者名と本文の区切りを推測して読み込みました。');
  if (out.length && !real) warnings.push('本文のあるメッセージがありませんでした。');
  return { fileName, group, msgs: out, warnings };
}

export function buildMessages(pf: ParsedFile, group: string, importId: string, demo: boolean): Msg[] {
  const seen = new Map<string, number>();
  return pf.msgs.map(m => {
    const base = `${group}|${m.ts}|${m.sender}|${fnv(m.text)}`;
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    return { id: `${base}|${n}`, group, ts: m.ts, ord: m.ord, sender: m.sender, text: m.text, sys: m.sys, importId, ...(demo ? { demo: true } : {}) };
  });
}

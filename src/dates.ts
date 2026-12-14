import { DAY, sod, eod, weekStart } from './util';

export type DueHit = { ts: number; hasTime: boolean; matched: string };
const WDX = '日月火水木金土';

function pickTime(t: string): { h: number; m: number } | null {
  let m = /(午前|午後)?\s*(\d{1,2})時(?:\s*(\d{1,2})分|(半))?/.exec(t);
  if (m) {
    let h = +m[2]; const mi = m[4] ? 30 : m[3] ? +m[3] : 0;
    if (m[1] === '午後' && h < 12) h += 12; else if (m[1] === '午前' && h === 12) h = 0;
    else if (!m[1] && h >= 1 && h <= 6) h += 12;
    if (h > 24 || mi > 59) return null; return { h: h % 24, m: mi };
  }
  m = /(?:^|[^\d:])(\d{1,2}):(\d{2})(?![\d])/.exec(t);
  if (m) { const h = +m[1], mi = +m[2]; if (h < 24 && mi < 60) return { h, m: mi }; }
  return null;
}
function ymdBase(base: number, mo: number, d: number, explicitY?: number): number | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  let y = explicitY ?? new Date(base).getFullYear();
  let ts = new Date(y, mo - 1, d).getTime();
  if (new Date(ts).getMonth() !== mo - 1) return null; // 2/30 など
  if (explicitY == null && ts < sod(base) - 45 * DAY) ts = new Date(y + 1, mo - 1, d).getTime();
  return ts;
}
const nextWd = (wd: number, base: number) => { const diff = (wd - new Date(base).getDay() + 7) % 7; return sod(base) + diff * DAY; };

export function parseDue(text: string, base: number): DueHit | null {
  const t = text.normalize('NFKC');
  let day: number | null = null, matched = '', m: RegExpExecArray | null;
  const ws = weekStart(base);
  if ((m = /(\d{4})[\/年.\-](\d{1,2})[\/月.\-](\d{1,2})日?/.exec(t))) { day = ymdBase(base, +m[2], +m[3], +m[1]); matched = m[0]; }
  if (day == null && (m = /(\d{1,2})月(\d{1,2})日/.exec(t))) { day = ymdBase(base, +m[1], +m[2]); matched = m[0]; }
  if (day == null && (m = /(?:^|[^\d\/])(\d{1,2})\/(\d{1,2})(?![\d\/])/.exec(t))) { day = ymdBase(base, +m[1], +m[2]); matched = m[0].trim(); }
  if (day == null && (m = /(今週|来週|再来週)の?([月火水木金土日])曜日?/.exec(t))) {
    const off = m[1] === '今週' ? 0 : m[1] === '来週' ? 7 : 14; day = ws + off * DAY + ((WDX.indexOf(m[2]) + 6) % 7) * DAY; matched = m[0];
  }
  if (day == null && (m = /(来週|再来週)(?:中|末|いっぱい|まで)/.exec(t))) { day = ws + (m[1] === '来週' ? 11 : 18) * DAY; matched = m[0]; }
  if (day == null && (m = /今週(?:中|末|いっぱい|まで)/.exec(t))) { const fri = ws + 4 * DAY; day = sod(base) > fri ? sod(base) : fri; matched = m[0]; }
  if (day == null && (m = /(?:^|[^\d])(\d{1,2})日(?=まで|迄|中|には|〆|締|期限)/.exec(t))) {
    const d = +m[1]; const b = new Date(base); let mo = b.getMonth(), y = b.getFullYear(); if (d < b.getDate()) { mo++; if (mo > 11) { mo = 0; y++; } }
    const ts = new Date(y, mo, d).getTime(); if (new Date(ts).getDate() === d) { day = ts; matched = m[0]; }
  }
  if (day == null && (m = /明々後日|明後日|あさって|明日|あした|あす|今日|本日|きょう|今夜|今晩/.exec(t))) {
    const w = m[0]; const off = /明々後日/.test(w) ? 3 : /明後日|あさって/.test(w) ? 2 : /明日|あした|あす/.test(w) ? 1 : 0; day = sod(base) + off * DAY; matched = w;
  }
  if (day == null && (m = /([月火水木金土日])曜日?(?=まで|迄|中|に|には|の|午前|午後|\d|から|朝)/.exec(t))) { day = nextWd(WDX.indexOf(m[1]), base); matched = m[0]; }
  if (day == null && (m = /(?:今月|月)末|今月中/.exec(t))) { const b = new Date(base); day = new Date(b.getFullYear(), b.getMonth() + 1, 0).getTime(); matched = m[0]; }
  if (day == null && (m = /来月(\d{1,2})日/.exec(t))) { const b = new Date(base); const ts = new Date(b.getFullYear(), b.getMonth() + 1, +m[1]).getTime(); day = ts; matched = m[0]; }
  if (day == null) return null;
  const tm = pickTime(t);
  if (tm) { const d = new Date(day); d.setHours(tm.h, tm.m, 0, 0); return { ts: d.getTime(), hasTime: true, matched }; }
  return { ts: eod(day), hasTime: false, matched };
}

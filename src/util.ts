export const DAY = 86400000;
export const pad = (n: number) => String(n).padStart(2, '0');
export const WD = '日月火水木金土';
export function fnv(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}
export const sod = (ts: number) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const eod = (ts: number) => { const d = new Date(ts); d.setHours(23, 59, 59, 999); return d.getTime(); };
export const addDays = (ts: number, n: number) => { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); };
export const ymd = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const fmtD = (ts: number) => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`; };
export const fmtT = (ts: number) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const fmtDT = (ts: number) => `${fmtD(ts)} ${fmtT(ts)}`;
export const fmtFull = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${fmtT(ts)}`; };
export function parseYmd(s: string): number | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s); if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3]).getTime();
}
// 週の始まり(月曜)
export const weekStart = (ts: number) => { const d = new Date(sod(ts)); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return d.getTime(); };
export const uid = (p: string) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

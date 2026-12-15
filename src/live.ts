// LINE公式アカウント(Bot)がグループで受け取った発言を、無料の受け口(Googleスクリプト)から取り込む
import * as db from './db';
import { commit, reextract } from './service';
import type { Preview } from './service';
import { uid } from './util';

export type LiveResult = { added: number; groups: string[]; error?: string; got?: number };
type Row = [number, string, string, string];

export async function syncLive(full = false): Promise<LiveResult> {
  const s = await db.getSettings();
  if (!s.liveUrl || !s.liveKey) return { added: 0, groups: [] };
  let rows: Row[] = [];
  try {
    const u = `${s.liveUrl}${s.liveUrl.includes('?') ? '&' : '?'}k=${encodeURIComponent(s.liveKey)}&since=${full ? 0 : s.liveLast || 0}`;
    const r = await fetch(u, { cache: 'no-store' }); const j = await r.json();
    if (!j.ok) return { added: 0, groups: [], error: '合言葉(キー)が違うようです' };
    rows = j.rows as Row[];
  } catch (e) { return { added: 0, groups: [], error: '受け口につながりません' }; }
  if (!rows.length) return { added: 0, groups: [], got: 0 };
  const by = new Map<string, Row[]>(); let maxTs = s.liveLast || 0;
  for (const r of rows) { maxTs = Math.max(maxTs, r[0]); (by.get(r[1]) || by.set(r[1], []).get(r[1])!).push(r); }
  const items: Preview[] = [];
  for (const [group, rs] of by) {
    // 分までに丸める(あとからTXTを読み込んでも、同じメッセージとして重複しないように)
    const msgs = rs.map((r, i) => ({ ts: Math.floor(r[0] / 60000) * 60000, sender: r[2] || 'メンバー', text: r[3], sys: false, ord: i }));
    items.push({ id: uid('pv'), pf: { fileName: 'LINEリアルタイム', group, msgs, warnings: [] }, group, newCount: msgs.length, dupCount: 0, from: msgs[0].ts, to: msgs[msgs.length - 1].ts });
  }
  const res = await commit(items);
  await db.saveSettings({ ...(await db.getSettings()), liveLast: maxTs });
  if (res.added) await reextract(res.groups);
  return { added: res.added, groups: res.groups, got: rows.length };
}

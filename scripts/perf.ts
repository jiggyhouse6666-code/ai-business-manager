import { parseLine, buildMessages } from '../src/parser';
import { extractGroup } from '../src/extract';
const names = ['山田太郎', '佐藤社長', ...Array.from({ length: 25 }, (_, i) => `メンバー${i}号`)];
const phr = ['お疲れ様です。', '明日までに資料の確認をお願いします。', '了解しました', '今日は会議です。15時から。', 'A社の見積書を送付しました', '山田さん、来週の金曜までに報告をお願いします。', 'ありがとうございます', '決定事項: 来月から開始', 'これはどうですか？', '[スタンプ]'];
let out = '[LINE] 大きなグループのトーク履歴\n保存日時：2026/12/15 09:00\n';
let d = new Date(2026, 5, 1); let n = 0;
while (n < 60000) {
  out += `\n${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}(月)\n`;
  for (let i = 0; i < 300; i++, n++) out += `${String(8 + Math.floor(i / 30)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}\t${names[(n * 7) % names.length]}\t${phr[(n * 13) % phr.length]}\n`;
  d = new Date(d.getTime() + 86400000);
}
console.log('size MB', (out.length / 1e6).toFixed(1));
let t = Date.now(); const pf = parseLine(out, 'big.txt'); console.log('parse', pf.msgs.length, Date.now() - t, 'ms');
t = Date.now(); const ms = buildMessages(pf, pf.group, 'x', false); console.log('build', Date.now() - t, 'ms');
t = Date.now(); const r = extractGroup(ms, { myNames: ['山田太郎'], bossNames: ['佐藤社長'] }, Date.now(), pf.group); console.log('extract', r.tasks.length, 'tasks', r.events.length, 'events', Date.now() - t, 'ms');

import { parseLine, buildMessages } from '../src/parser';
import { extractGroup } from '../src/extract';
import { sortTasks } from '../src/logic';
import { demoFiles, DEMO_SETTINGS } from '../src/demo';
import { parseDue } from '../src/dates';
import { ymd, sod, DAY } from '../src/util';

let fail = 0;
const ok = (c: boolean, m: string) => { if (!c) { fail++; console.log('  NG:', m); } else console.log('  ok:', m); };
const now = new Date(2026, 11, 15, 10, 0).getTime();   // 2026-12-15(火) 10:00

console.log('# dates');
const d = (s: string) => { const r = parseDue(s, now); return r ? ymd(r.ts) + (r.hasTime ? ' ' + new Date(r.ts).getHours() + ':' + new Date(r.ts).getMinutes() : '') : null; };
ok(d('明日までに') === '2026-12-16', '明日 → ' + d('明日までに'));
ok(d('明後日の13時') === '2026-12-17 13:0', '明後日13時 → ' + d('明後日の13時'));
ok(d('来週の金曜までに') === '2026-12-25', '来週の金曜 → ' + d('来週の金曜までに'));
ok(d('今週中に') === '2026-12-18', '今週中 → ' + d('今週中に'));
ok(d('12/20までに') === '2026-12-20', '12/20 → ' + d('12/20までに'));
ok(d('1月5日15:30から') === '2027-01-05 15:30', '1月5日 → ' + d('1月5日15:30から'));
ok(d('今月末まで') === '2026-12-31', '月末 → ' + d('今月末まで'));
ok(d('水曜14時から') === '2026-12-16 14:0', '水曜14時 → ' + d('水曜14時から'));
ok(d('よろしくお願いします') === null, '期限なし → null');

console.log('# parser (iPhone形式 + 複数行引用 + スタンプ)');
const files = demoFiles(now);
const pf = parseLine(files[0].text, files[0].fileName);
ok(pf.group === '【テスト】営業チーム', 'グループ名 ' + pf.group);
ok(pf.msgs.length === 18, 'メッセージ数 ' + pf.msgs.length);
const multi = pf.msgs.find(m => m.text.includes('契約書'));
ok(!!multi && multi.text.split('\n').length === 4 && !multi.text.startsWith('"'), '複数行(引用符つき)が1件にまとまる');
ok(pf.msgs.filter(m => m.sys).length === 2, 'スタンプ・入室はシステム扱い');
const ms1 = buildMessages(pf, pf.group, 'i1', false), ms2 = buildMessages(pf, pf.group, 'i2', false);
ok(JSON.stringify(ms1.map(m => m.id)) === JSON.stringify(ms2.map(m => m.id)), '同じファイルを読むとIDが一致(重複防止)');
ok(new Set(ms1.map(m => m.id)).size === ms1.length, 'IDが重複しない');

console.log('# parser (Android風 / 日付表記ゆれ)');
const and = `[LINE] 別グループのトーク履歴\n保存日時：2026/12/15 09:00\n\n2026.12.14 月曜日\n午後 3:05\t山田\tおはよう\n午前 9:10\t山田\t二行目あり\nつづき\n\n2026年12月15日(火)\n9:00\t鈴木\tこんにちは\n`;
const pa = parseLine(and, 'x.txt');
ok(pa.msgs.length === 3, 'Android/表記ゆれ 3件: ' + pa.msgs.length);
ok(pa.msgs[0].ts === new Date(2026, 11, 14, 15, 5).getTime(), '午後3:05 → 15:05');
ok(pa.msgs[1].text === '二行目あり\nつづき', '改行の続き行を連結');
ok(parseLine('ゴミ', 'a.txt').warnings.length > 0, '壊れたファイルは警告');

console.log('# extract (テスト設定: 自分=サンプル太郎 社長=サンプル社長)');
const all = files.map(f => { const p = parseLine(f.text, f.fileName); return { g: p.group, ms: buildMessages(p, p.group, 'd', true) }; });
const A = extractGroup(all[0].ms, DEMO_SETTINGS, now, all[0].g), B = extractGroup(all[1].ms, DEMO_SETTINGS, now, all[1].g);
const T = [...A.tasks, ...B.tasks];
for (const t of T) console.log(`   [${t.kind}/${t.status}] ${t.title}  due=${t.due ? ymd(t.due) : '-'} conf=${t.confidence.toFixed(2)} ${t.urgent ? '急' : ''}`);
for (const e of [...A.events, ...B.events]) console.log(`   [予定] ${e.title} ${ymd(e.start)}${e.allDay ? '' : ' ' + new Date(e.start).getHours() + '時'}`);
const f = (kind: string, s: string) => T.find(t => t.kind === kind && t.title.includes(s));
ok(!!f('mine', 'A社の見積書'), '社長→自分: A社の見積書');
ok(f('mine', 'A社の見積書')?.status === 'doing', 'A社見積書: 「承知しました」で対応中(推測)');
ok(f('mine', 'B社')?.status === 'done' && f('mine', 'B社')?.urgent === true, 'B社見積書: 至急 + 送付しましたで完了(推測)');
ok(!!f('check', '請求書') && f('check', '請求書')?.status === 'waiting_me', '依頼して確認: 請求書 → 相手が完了報告 → 自分の確認待ち');
ok(!!f('mine', '月次報告') && !!f('mine', '月次報告')?.due, '月次報告: 来週金曜');
ok(!!f('mine', 'C社') && ymd(f('mine', 'C社')!.due!) === '2026-12-15', 'C社電話: 今日中');
ok(T.filter(t => t.kind === 'decision').length >= 2, '決定事項 ' + T.filter(t => t.kind === 'decision').length + '件');
ok(!!f('reply', '資料は届いて'), '返信が必要: 佐藤さんの質問');
ok(!!f('reply', '定例の日程'), '返信が必要: 1対1の質問');
ok(!T.some(t => t.kind === 'reply' && t.title.includes('出席できますか')), '返信済みの質問はタスクにしない');
ok(!!f('check', '売上データ') || !!f('delegated', '売上データ'), '依頼: 売上データ(1対1)');
ok(!!f('mine', '契約書の最終チェック') && !!f('mine', '見積の再提出'), '「以下の件」の下の項目を1件ずつタスク化');
ok(!T.some(t => t.title === '今日中でお願いします。'), '「今日中でお願いします」は直前の依頼にくっつく');
ok(A.events.length + B.events.length >= 3, '予定 ' + (A.events.length + B.events.length) + '件');
const A2 = extractGroup(all[0].ms, DEMO_SETTINGS, now + 1000, all[0].g);
ok(JSON.stringify(A2.tasks.map(t => t.id)) === JSON.stringify(A.tasks.map(t => t.id)), '再抽出してもタスクIDが同じ(重複しない)');
ok(T.every(t => t.evidence.length > 0 && t.reasons.length > 0), '全タスクに根拠と理由がある');
ok(T.every(t => t.state === 'candidate'), '抽出直後はすべて「候補」');

console.log('# メンション');
{
  const t0 = now - 3600e3;
  const mk = (i: number, sender: string, text: string, dt = 0) => ({ id: 'mm' + i, group: 'G', ts: t0 + i * 60e3 + dt, ord: i, sender, text, sys: false, importId: 'x' });
  const ms = [
    mk(1, '田中', '@サンプル太郎 先日の件'),
    mk(2, '田中', '明日の資料、サンプル太郎さんも見ておいてください'),
    mk(3, '鈴木', '@サンプル太郎 ありがとうございます'),
    mk(4, '鈴木', '今日は寒いですね'),
    mk(5, '佐藤', '@サンプル太郎 来月のイベントの件', 20 * 3600e3),
    mk(6, 'サンプル太郎', '了解です', 20 * 3600e3 + 5000)
  ];
  // 佐藤の発言だけ、直後に本人が返信している(田中・鈴木の発言から見ると返信は20時間後で、12時間を超える)
  const R = extractGroup(ms, DEMO_SETTINGS, now, 'G').tasks;
  ok(R.some(t => t.kind === 'reply' && t.title.startsWith('メンション:') && t.requester === '田中'), '依頼の語がなくてもメンションされた発言が上がる');
  ok(R.filter(t => t.requester === '田中').some(t => t.toMe), 'メンションされた発言のタスクには「自分宛」の印がつく');
  ok(sortTasks([{ ...R[0], toMe: undefined, due: now + 1000, id: 'zz1' }, ...R.filter(t => t.toMe)], now)[0].toMe === true, '自分宛は並びの一番上に来る');
  ok(!R.some(t => t.requester === '鈴木'), 'お礼だけのメンション・メンションなしの雑談は上げない');
  ok(!R.some(t => t.requester === '佐藤'), 'すでに自分が返信したメンションは上げない');
  ok(R.filter(t => t.requester === '田中').length >= 1, '依頼語つきの発言は従来どおり(重複して2件にならない) → ' + R.filter(t => t.requester === '田中').map(t => t.title).join(' / '));
}

console.log(fail ? `\nFAILED ${fail}` : '\nALL OK');
process.exit(fail ? 1 : 0);

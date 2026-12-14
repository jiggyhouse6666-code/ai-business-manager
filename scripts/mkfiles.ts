import { demoFiles } from '../src/demo';
import { writeFileSync } from 'fs';
const fs = demoFiles(Date.now());
const conv = (s: string) => s.replace(/サンプル太郎/g, '山田太郎').replace(/サンプル社長/g, '佐藤社長').replace(/【テスト】/g, '');
fs.forEach((f, i) => writeFileSync(`/tmp/abm_test/${i}.txt`, conv(f.text)));
// Android風(日付表記ゆれ・複数行) の別ファイル
const d = new Date(); const y = d.getFullYear(), m = d.getMonth() + 1, dd = d.getDate();
writeFileSync('/tmp/abm_test/android.txt', `[LINE] 現場チームのトーク履歴\n保存日時：${y}/${m}/${dd} 09:00\n\n${y}.${String(m).padStart(2,'0')}.${String(dd).padStart(2,'0')} 日曜日\n午前 8:30\t山田太郎\t鈴木さん、現場の写真を送ってください。\n午前 8:45\t鈴木\t了解です。\n午前 9:10\t鈴木\t山田さん、明日の午前10時に搬入の打ち合わせは可能ですか？\n`);
console.log('ok');

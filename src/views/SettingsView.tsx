import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { Section } from '../ui';
import * as db from '../db';
import { reextract } from '../service';
import { counts, listSnaps, takeSnap, lost, restoreMissing, restoreStates } from '../safety';
import type { Snap, Counts } from '../safety';
import { buildExport, importClaude } from '../claude';
import { exportAll, restore, download, shareFile, persistStatus, requestPersist } from '../backup';
import { ymd, fmtFull } from '../util';
import { syncLive } from '../live';

const split = (s: string) => [...new Set(s.split(/[\n,、，]+/).map(x => x.trim()).filter(Boolean))];

export default function SettingsView() {
  const { settings, groups, refresh, toast, busy, hasDemo } = useStore();
  const [me, setMe] = useState(settings.myNames.join('\n')), [boss, setBoss] = useState(settings.bossNames.join('\n'));
  const [liveUrl, setLiveUrl] = useState(settings.liveUrl || ''), [liveKey, setLiveKey] = useState(settings.liveKey || '');
  const [snaps, setSnaps] = useState<Snap[]>([]); const [cnt, setCnt] = useState<Counts | null>(null); const [smsg, setSmsg] = useState('');
  const loadSafe = async () => { setSnaps(await listSnaps()); setCnt(await counts()); };
  useEffect(() => { loadSafe().catch(() => {}); }, [groups.length]);
  const [senders, setSenders] = useState<{ name: string; n: number }[]>([]);
  useEffect(() => { db.sendersOf().then(setSenders); }, [groups.length]);
  useEffect(() => { setMe(settings.myNames.join('\n')); setBoss(settings.bossNames.join('\n')); }, [settings.myNames.join('|'), settings.bossNames.join('|')]);
  const addName = (target: 'me' | 'boss', n: string) => {   // 片方に入れたら、もう片方からは外す(自分と社長が混ざらないように)
    const rm = (v: string) => split(v).filter(x => x !== n).join('\n');
    if (target === 'me') { setMe(split(me + '\n' + n).join('\n')); setBoss(rm(boss)); } else { setBoss(split(boss + '\n' + n).join('\n')); setMe(rm(me)); }
  };
  const saveNames = async (rex: boolean) => {
    const s = { ...settings, myNames: split(me), bossNames: split(boss) }; await db.saveSettings(s); busy(rex ? '候補を探し直しています…' : null);
    if (rex) { const r = await reextract(); toast(`保存しました(新しい候補 ${r.newTasks}件)`); } else toast('保存しました');
    await refresh(); busy(null);
  };

  // Claude連携
  const [xg, setXg] = useState(''); const [xd, setXd] = useState('30'); const [xm, setXm] = useState('1500'); const [xdemo, setXdemo] = useState(false);
  const [exp, setExp] = useState<{ text: string; count: number; skipped: number } | null>(null); const [paste, setPaste] = useState(''); const [cmsg, setCmsg] = useState('');
  const makeExp = async () => {
    busy('分析用データを作っています…');
    try {
      const r = await buildExport({ group: xg || undefined, days: +xd, max: +xm, includeDemo: xdemo }, settings);
      await db.saveSettings({ ...settings, lastExport: { at: Date.now(), map: r.map } }); await refresh(); setExp({ text: r.text, count: r.count, skipped: r.skipped });
    } finally { busy(null); }
  };
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); toast('コピーしました'); } catch { toast('コピーできませんでした。「ファイルに保存」を使ってください'); } };
  const doImport = async () => {
    try { const r = await importClaude(paste, settings); await refresh(); setCmsg(`取り込みました: タスク候補${r.tasks}件・予定候補${r.events}件${r.noEvidence ? `(根拠が見つからない${r.noEvidence}件は信頼度を下げています)` : ''}${r.skipped ? ` / 重複・不正でスキップ${r.skipped}件` : ''}。「タスク」の「候補」で確認してください。`); setPaste(''); }
    catch (e) { setCmsg('取り込めません: ' + (e as Error).message); }
  };

  // バックアップ
  const [incl, setIncl] = useState(true); const [rf, setRf] = useState<File | null>(null); const [mode, setMode] = useState<'merge' | 'replace'>('merge'); const [bmsg, setBmsg] = useState('');
  const [stor, setStor] = useState<{ persisted: boolean; usage?: number; quota?: number }>({ persisted: false });
  useEffect(() => { persistStatus().then(setStor); }, []);
  const fname = () => `AI秘書バックアップ_${ymd(Date.now())}.json`;
  const doBackup = async (share: boolean) => {
    busy('バックアップを作っています…');
    try {
      const t = await exportAll(incl); const ok = share ? await shareFile(fname(), t) : false;
      if (!ok) download(fname(), t);
      await db.saveSettings({ ...(await db.getSettings()), lastBackup: Date.now() }); await refresh(); setBmsg(`バックアップを書き出しました(${(t.length / 1024 / 1024).toFixed(2)}MB)`);
    } finally { busy(null); }
  };
  const doRestore = async () => {
    if (!rf) return; busy('復元しています…');
    try { const r = await restore(await rf.text(), mode); await refresh(); setBmsg(`復元しました: メッセージ${r.messages}件・タスク${r.tasks}件・予定${r.events}件`); setRf(null); } catch (e) { setBmsg('復元できません: ' + (e as Error).message); } finally { busy(null); }
  };
  const [wipe, setWipe] = useState(false); const [wtxt, setWtxt] = useState('');
  const doWipe = async () => { busy('削除しています…'); await db.wipeAll(); await refresh(); busy(null); setWipe(false); setWtxt(''); toast('すべてのデータを削除しました'); };
  const mb = (n?: number) => n == null ? '-' : (n / 1024 / 1024).toFixed(1) + 'MB';

  return (<>
    <Section title="あなたの名前の設定">
      <div className="small dim">LINEで表示される、あなたの名前です(複数OK・1行に1つ)。これで「自分の仕事」と「他人に頼んだ仕事」を分けます。</div>
      <label>自分の名前<textarea rows={2} value={me} onChange={e => setMe(e.target.value)} placeholder="例: しん" data-testid="my-names" /></label>
      <label>社長・上長の名前<textarea rows={2} value={boss} onChange={e => setBoss(e.target.value)} placeholder="例: 山田社長" data-testid="boss-names" /></label>
      {senders.length > 0 && <div className="small dim">読み込んだトークの送信者。名前の右のボタンで「自分」か「社長・上長」に入れます:
        <div className="sndr">{senders.slice(0, 14).map(x => { const isMe = split(me).includes(x.name), isBoss = split(boss).includes(x.name); return (
          <div key={x.name} className="sndr-row"><span className="grow">{x.name}</span>
            <button className={`mini2 ${isMe ? 'on' : ''}`} onClick={() => addName('me', x.name)} data-testid="add-me">{isMe ? '✓ 自分' : '自分'}</button>
            <button className={`mini2 ${isBoss ? 'on' : ''}`} onClick={() => addName('boss', x.name)} data-testid="add-boss">{isBoss ? '✓ 社長・上長' : '社長・上長'}</button></div>); })}</div></div>}
      <div className="btns"><button className="btn gold" onClick={() => saveNames(true)} data-testid="save-names">保存して候補を探し直す</button><button className="btn" onClick={() => saveNames(false)}>保存だけ</button></div>
    </Section>

    <Section title="LINEリアルタイム取り込み">
      <div className="small dim">LINE公式アカウント(Bot)をグループに入れると、発言が自動で入ってきます。受け口の準備は <a className="link" href="./setup.html">こちらの手順ページ</a>。</div>
      <label>受け口のURL<input value={liveUrl} onChange={e => setLiveUrl(e.target.value)} placeholder="https://script.google.com/macros/s/…/exec" autoCapitalize="off" autoCorrect="off" data-testid="live-url" /></label>
      <label>合言葉(キー)<input value={liveKey} onChange={e => setLiveKey(e.target.value)} autoCapitalize="off" autoCorrect="off" data-testid="live-key" /></label>
      <div className="btns"><button className="btn gold" data-testid="live-save" onClick={async () => { await db.saveSettings({ ...settings, liveUrl: liveUrl.trim(), liveKey: liveKey.trim(), liveLast: settings.liveUrl === liveUrl.trim() ? settings.liveLast : 0 }); await refresh(); toast('保存しました'); }}>保存</button>
        <button className="btn" data-testid="live-test" onClick={async () => { busy('受け口を確認しています…'); const r = await syncLive(true); busy(null); await refresh(); toast(r.error ? r.error : `受け口 ${r.got ?? 0}件中、新着 ${r.added}件`); }}>今すぐ取り込む</button></div>
    </Section>
    <Section title="Claude連携(高度な分析・無料)">
      <div className="small dim">APIは使いません。①分析用データをコピー → ②Claudeのアプリに貼り付け → ③返ってきたJSONをここへ貼り付け、の流れです。結果は「候補」に入るので、あなたが確認してから承認します。</div>
      <div className="row2">
        <label>グループ<select value={xg} onChange={e => setXg(e.target.value)}><option value="">すべて</option>{groups.filter(g => !g.demo).map(g => <option key={g.group}>{g.group}</option>)}</select></label>
        <label>期間<select value={xd} onChange={e => setXd(e.target.value)}><option value="7">直近7日</option><option value="30">直近30日</option><option value="90">直近90日</option><option value="0">すべて</option></select></label>
      </div>
      <div className="row2">
        <label>最大件数<select value={xm} onChange={e => setXm(e.target.value)}><option value="500">500件</option><option value="1500">1,500件</option><option value="3000">3,000件</option></select></label>
        {hasDemo && <label className="chk"><input type="checkbox" checked={xdemo} onChange={e => setXdemo(e.target.checked)} /> テストデータも含める</label>}
      </div>
      <div className="btns"><button className="btn gold" onClick={makeExp} data-testid="make-export">分析用データを作る</button></div>
      {exp && <div className="exp" data-testid="export-box">
        <div className="small">{exp.count.toLocaleString()}件のメッセージ{exp.skipped ? `(古い${exp.skipped}件は省略)` : ''} ／ 約{Math.round(exp.text.length / 1000)}千文字</div>
        <div className="btns"><button className="btn gold sm" onClick={() => copy(exp.text)} data-testid="copy-export">コピー</button>
          <button className="btn sm" onClick={() => download('LINE分析用データ.txt', exp.text, 'text/plain')} data-testid="save-export">ファイルに保存</button>
          <button className="btn sm" onClick={async () => { if (!(await shareFile('LINE分析用データ.txt', exp.text, 'text/plain'))) toast('この端末では共有できません'); }}>共有</button></div>
        <textarea readOnly rows={6} value={exp.text.slice(0, 1500) + (exp.text.length > 1500 ? '\n…(続きはコピーに含まれます)' : '')} />
      </div>}
      <label>Claudeの回答(JSON)を貼り付け<textarea rows={5} value={paste} onChange={e => setPaste(e.target.value)} placeholder='{"tasks":[…],"events":[…]}' data-testid="claude-paste" /></label>
      <div className="btns"><button className="btn gold" onClick={doImport} disabled={!paste.trim()} data-testid="claude-import">候補として取り込む</button></div>
      {cmsg && <div className="note" data-testid="claude-msg">{cmsg}</div>}
    </Section>

    <Section title="バックアップと復元">
      <div className="small dim">最後のバックアップ: {settings.lastBackup ? fmtFull(settings.lastBackup) : 'まだありません'}</div>
      <label className="chk"><input type="checkbox" checked={incl} onChange={e => setIncl(e.target.checked)} /> LINEのメッセージも含める(外すとファイルが小さくなります)</label>
      <div className="btns"><button className="btn gold" onClick={() => doBackup(false)} data-testid="backup">JSONを書き出す</button><button className="btn" onClick={() => doBackup(true)}>共有(メール・ファイルへ)</button></div>
      <label>復元するファイル<input type="file" accept=".json,application/json" onChange={e => setRf(e.target.files?.[0] || null)} data-testid="restore-file" /></label>
      <div className="row2"><label>復元の方法<select value={mode} onChange={e => setMode(e.target.value as 'merge' | 'replace')}><option value="merge">いまのデータに足す(安全)</option><option value="replace">いまのデータを置き換える</option></select></label></div>
      <div className="btns"><button className="btn" onClick={doRestore} disabled={!rf} data-testid="restore">復元する</button></div>
      {bmsg && <div className="note" data-testid="backup-msg">{bmsg}</div>}
    </Section>

    <Section title="データの安全(退避と件数チェック)">
      {cnt && <div className="small" data-testid="counts">いまの件数(全部・古いものも含む): メッセージ {cnt.messages} ／ タスク {cnt.tasks}(候補 {cnt.cand}・承認済み {cnt.active}・却下 {cnt.rejected}・未完了 {cnt.open}) ／ 予定 {cnt.events}</div>}
      <div className="small dim">大きな変更の前と1日1回、自動で退避します(この端末の中)。「改善前」の退避は消えません。</div>
      <div className="btns"><button className="btn gold sm" data-testid="snap-now" onClick={async () => { await takeSnap('manual', '手動で退避'); await loadSafe(); toast('いまの状態を退避しました'); }}>いま退避する</button></div>
      {snaps.map(sn => (
        <div key={sn.key} className="card tight" data-testid="snap">
          <div className="small"><b>{sn.kind === 'base' ? '改善前の状態' : sn.kind === 'manual' ? '手動' : '自動'}</b> {fmtFull(sn.at)}　{sn.reason}</div>
          <div className="small dim">メッセージ {sn.counts.messages} ／ タスク {sn.counts.tasks}(候補 {sn.counts.cand}・承認済み {sn.counts.active}・却下 {sn.counts.rejected}) ／ 予定 {sn.counts.events}</div>
          <div className="btns">
            <button className="btn sm" onClick={async () => { const l = await lost(sn); setSmsg(l.tasks.length || l.events.length || l.messages ? `この退避より減っている: タスク ${l.tasks.length}件・予定 ${l.events.length}件・メッセージ ${l.messages}件` : 'この退避から減ったものはありません(承認・却下・完了・予定・メッセージ)'); }}>いまと比べる</button>
            <button className="btn sm" onClick={async () => { const r = await restoreMissing(sn); await refresh(); await loadSafe(); setSmsg(`消えていたものを戻しました: タスク ${r.tasks}件・予定 ${r.events}件(いまある分は変えていません)`); }}>消えたものだけ戻す</button>
            <button className="btn ghost sm" onClick={async () => { if (!window.confirm('この退避の時点の「承認・却下・完了」などの状態に戻します。そのあとに変えた分は上書きされます。よろしいですか?')) return; const n = await restoreStates(sn); await refresh(); await loadSafe(); setSmsg(`状態を戻しました: ${n}件`); }}>状態も戻す</button>
          </div>
        </div>))}
      {smsg && <div className="note" data-testid="snap-msg">{smsg}</div>}
    </Section>

    <Section title="データの保存状態">
      <div className="small">保存先: この端末のブラウザ内(IndexedDB) ／ 使用量 {mb(stor.usage)} ／ 永続化: <b>{stor.persisted ? 'オン(消えにくい)' : 'オフ'}</b></div>
      {!stor.persisted && <div className="btns"><button className="btn sm" onClick={async () => { const ok = await requestPersist(); setStor(await persistStatus()); toast(ok ? '永続化をオンにしました' : 'ブラウザが許可しませんでした。ホーム画面に追加すると安定します'); }} data-testid="persist">データを消えにくくする</button></div>}
      <div className="small dim">iPhoneは、Safariで「共有 → ホーム画面に追加」して使うと、データが消えにくくなります。定期的なバックアップもおすすめです。</div>
    </Section>

    <Section title="データの削除">
      <div className="btns">
        {!wipe ? <button className="btn danger" onClick={() => setWipe(true)} data-testid="wipe">すべてのデータを削除…</button> : (
          <div className="confirm col"><div>メッセージ・タスク・予定・設定がすべて消えます。元に戻せません(先にバックアップを)。確認のため「削除」と入力してください。</div>
            <div className="row2"><input value={wtxt} onChange={e => setWtxt(e.target.value)} data-testid="wipe-text" /><button className="btn danger" disabled={wtxt !== '削除'} onClick={doWipe} data-testid="wipe-yes">削除する</button></div>
            <button className="btn ghost sm" onClick={() => { setWipe(false); setWtxt(''); }}>やめる</button></div>)}
      </div>
    </Section>
    <div className="dim small" style={{ textAlign: 'center', padding: '8px 0 20px' }}>アプリの版: 12/27 00:10(LINE本文を開いた時の表示くずれを修正)</div>
  </>);
}

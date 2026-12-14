import { useRef, useState } from 'react';
import { useStore } from '../store';
import { Section, Empty } from '../ui';
import { readFile, makePreview, recount, commit, reextract, loadDemo } from '../service';
import type { Preview } from '../service';
import * as db from '../db';
import { fmtFull, fmtD } from '../util';

export default function ImportView() {
  const { settings, groups, imports, refresh, toast, busy, go } = useStore();
  const [pv, setPv] = useState<Preview[]>([]); const [msg, setMsg] = useState<string>(''); const [drag, setDrag] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const inp = useRef<HTMLInputElement>(null);

  const addFiles = async (fl: FileList | File[]) => {
    const files = [...fl]; if (!files.length) return; busy('ファイルを解析しています…'); setMsg('');
    try {
      const keys = await db.msgKeys(); const out: Preview[] = [];
      for (const f of files) { out.push(await makePreview(f.name, await readFile(f), keys)); await new Promise(r => setTimeout(r)); }
      setPv(p => [...p, ...out]);
    } catch (e) { setMsg('読み込みに失敗しました: ' + (e as Error).message); } finally { busy(null); if (inp.current) inp.current.value = ''; }
  };
  const [paste, setPaste] = useState(''); const [pgroup, setPgroup] = useState('');
  const fromText = async (text: string) => {
    if (!text.trim()) { setMsg('貼り付ける文章が空です'); return; }
    busy('解析しています…');
    try { const keys = await db.msgKeys(); const p = await makePreview((pgroup.trim() || '貼り付け') + '.txt', text, keys); if (pgroup.trim()) { const n = await recount(p, pgroup.trim(), keys); setPv(a => [...a, n]); } else setPv(a => [...a, p]); setPaste(''); }
    catch (e) { setMsg('読み込みに失敗しました: ' + (e as Error).message); } finally { busy(null); }
  };
  const clip = async () => { try { const t = await navigator.clipboard.readText(); if (!t.trim()) { setMsg('コピーした内容がありません。先にLINEの「トーク履歴を送信 → コピー」をしてください'); return; } await fromText(t); } catch { setMsg('貼り付けの許可が出なかったので、下の枠に長押しで貼り付けてください'); } };
  const rename = async (i: number, group: string) => { const keys = await db.msgKeys(); const n = await recount(pv[i], group, keys); setPv(p => p.map((x, k) => k === i ? n : x)); };
  const run = async () => {
    const items = pv.filter(p => p.pf.msgs.length); if (!items.length) { setMsg('読み込めるメッセージがありません'); return; }
    busy('保存しています…');
    try {
      const r = await commit(items); busy('タスク候補を探しています…');
      const ex = await reextract(r.groups); await refresh(); setPv([]);
      setMsg(`読み込み完了: 新しいメッセージ ${r.added.toLocaleString()}件 / 重複(スキップ) ${r.dup.toLocaleString()}件 / 新しい候補 タスク${ex.newTasks}件・予定${ex.newEvents}件` + (ex.autoDone ? ` / 完了の連絡を見つけて自動で更新 ${ex.autoDone}件` : ''));
      toast('読み込みました');
    } catch (e) { setMsg('エラー: ' + (e as Error).message); } finally { busy(null); }
  };
  const demo = async () => {
    busy('テストデータを作成しています…');
    try { const r = await loadDemo(); const ex = await reextract(r.groups); await refresh(); setMsg(`テストデータを入れました(メッセージ${r.added}件 → 候補 タスク${ex.newTasks}件)。「テスト」の印が付きます。`); } finally { busy(null); }
  };
  const delGroup = async (g: string) => { busy('削除しています…'); await db.deleteGroup(g); await refresh(); busy(null); setConfirm(null); toast('グループを削除しました'); };
  const again = async () => { busy('もう一度、候補を探しています…'); const ex = await reextract(); await refresh(); busy(null); setMsg(`再抽出しました: 新しい候補 タスク${ex.newTasks}件・予定${ex.newEvents}件(古い未確認の候補${ex.removed}件を整理)`); };

  return (<>
    {!settings.myNames.length && <div className="banner gold"><b>先に名前の設定をおすすめします。</b>設定しないと「自分の仕事」の判定がゆるくなります。<button className="btn gold sm" onClick={() => go('settings')}>設定へ</button></div>}
    <Section title="LINEのトーク履歴を読み込む">
      <div className={`drop ${drag ? 'on' : ''}`} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}>
        <p>TXTファイルを選んでください(複数OK・追加もOK)</p>
        <input ref={inp} type="file" accept=".txt,text/plain,.csv" multiple onChange={e => e.target.files && addFiles(e.target.files)} data-testid="file-input" id="fi" className="vh" />
        <label htmlFor="fi" className="btn gold" role="button" data-testid="pick">ファイルを選ぶ</label>
        <p className="small dim">LINEのトークを開く →右上のメニュー →「その他」→「トーク履歴を送信」→ ファイルに保存。同じトークを後から読み込み直しても、重複は入りません。</p>
      </div>
      <div className="pasteBox">
        <b>コピーして貼るだけで読み込む(ファイル保存なし)</b>
        <p className="small dim">LINEのトーク →メニュー →「トーク履歴を送信」→ 共有画面の「コピー」→ ここで下のボタン。</p>
        <button className="btn gold" onClick={clip} data-testid="paste-clip">コピーしたものを読み込む</button>
        <details><summary className="small dim">うまくいかない時は枠に貼り付け</summary>
          <input placeholder="グループ名(空なら自動)" value={pgroup} onChange={e => setPgroup(e.target.value)} data-testid="paste-group" />
          <textarea rows={4} value={paste} onChange={e => setPaste(e.target.value)} placeholder="ここに貼り付け" data-testid="paste-area" />
          <button className="btn sm" onClick={() => fromText(paste)} data-testid="paste-go">この文章を読み込む</button>
        </details>
      </div>
      {pv.length > 0 && (
        <div data-testid="previews">
          {pv.map((p, i) => (
            <div key={p.id} className="pv">
              <div className="pv-h"><b>{p.pf.fileName}</b><button className="link" onClick={() => setPv(a => a.filter((_, k) => k !== i))}>外す</button></div>
              <label>グループ名(変えられます)<input value={p.group} onChange={e => rename(i, e.target.value)} data-testid="pv-group" /></label>
              <div className="small">メッセージ {p.pf.msgs.length.toLocaleString()}件 ／ <b className="goldt">新規 {p.newCount.toLocaleString()}件</b> ／ 重複 {p.dupCount.toLocaleString()}件{p.from ? ` ／ ${fmtD(p.from)}〜${fmtD(p.to)}` : ''}</div>
              {p.pf.warnings.map((w, k) => <div key={k} className="err small">{w}</div>)}
            </div>
          ))}
          <div className="btns"><button className="btn gold" onClick={run} data-testid="do-import">読み込む</button><button className="btn ghost" onClick={() => setPv([])}>やめる</button></div>
        </div>
      )}
      {msg && <div className="note" data-testid="import-msg">{msg}</div>}
    </Section>
    <Section title="読み込み済みのグループ" right={groups.length ? <button className="btn sm" onClick={again} data-testid="reextract">候補を探し直す</button> : undefined}>
      {groups.length ? groups.map(g => (
        <div key={g.group} className="line col">
          <div className="row"><span className="grow"><b>{g.group}</b>{g.demo && <span className="tag demo">テスト</span>}<div className="dim small">{g.count.toLocaleString()}件 ／ {fmtD(g.from)}〜{fmtD(g.to)}</div></span>
            {confirm !== g.group ? <button className="btn ghost sm" onClick={() => setConfirm(g.group)} data-testid="grp-del">削除</button>
              : <span className="confirm">メッセージとタスクも消えます <button className="btn danger sm" onClick={() => delGroup(g.group)} data-testid="grp-del-yes">削除する</button> <button className="btn ghost sm" onClick={() => setConfirm(null)}>やめる</button></span>}
          </div>
        </div>
      )) : <Empty>まだ読み込んでいません</Empty>}
    </Section>
    <Section title="読み込み履歴">
      {imports.length ? imports.slice(0, 30).map(i => (
        <div key={i.id} className="line col"><div><b>{i.fileName}</b>{i.demo && <span className="tag demo">テスト</span>}</div>
          <div className="dim small">{fmtFull(i.at)} ／ {i.group} ／ 新規{i.added.toLocaleString()}件・重複{i.dup.toLocaleString()}件</div></div>
      )) : <Empty>履歴はありません</Empty>}
    </Section>
    <Section title="動作確認用のテストデータ">
      <div className="small dim">サンプルのLINEトークを入れて、動きを試せます。「テスト」の印が付き、いつでもまとめて消せます。実データとは混ざりません。</div>
      <div className="btns"><button className="btn" onClick={demo} data-testid="load-demo">テストデータを入れる</button></div>
    </Section>
  </>);
}

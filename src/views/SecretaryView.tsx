import { useState } from 'react';
import { useStore } from '../store';
import { ask, PRESET_QUESTIONS } from '../secretary';
import type { Answer } from '../secretary';
import { Chip, Evidence, Section } from '../ui';

export default function SecretaryView() {
  const { tasks, events, settings, now, openTask } = useStore();
  const [q, setQ] = useState(''); const [ans, setAns] = useState<Answer | null>(null); const [asked, setAsked] = useState(''); const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const run = async (text: string) => {
    if (!text.trim()) return; setBusy(true); setAsked(text); setQ(text); setOpen(new Set());
    try { setAns(await ask(text, { tasks, events, settings, now: Date.now() })); } finally { setBusy(false); }
  };
  const toggle = (k: string) => { const n = new Set(open); n.has(k) ? n.delete(k) : n.add(k); setOpen(n); };
  return (<>
    <Section title="AI秘書">
      <div className="small dim">質問を選ぶか、自由に入力してください。回答は、読み込んだLINEと承認済みのタスクから作ります(通信なし・無料)。</div>
      <div className="chips wrap" data-testid="presets">{PRESET_QUESTIONS.map(p => <Chip key={p} on={asked === p} onClick={() => run(p)}>{p}</Chip>)}</div>
      <form className="bar" onSubmit={e => { e.preventDefault(); run(q); }}>
        <input className="search" value={q} onChange={e => setQ(e.target.value)} placeholder="例: 田中さんに頼んだことは？ / 見積書" data-testid="ask-input" />
        <button className="btn gold" type="submit" data-testid="ask-go">質問</button>
      </form>
    </Section>
    {busy && <div className="empty">調べています…</div>}
    {ans && !busy && (
      <Section title={ans.title}>
        {ans.sections.map((s, i) => (
          <div key={i} className="ans-sec">
            <h3>{s.head}</h3>
            {s.items.map((it, j) => {
              const k = `${i}-${j}`;
              return (
                <div key={k} className="ans-item">
                  <div className="ans-main" onClick={() => it.taskId && openTask(it.taskId)} role={it.taskId ? 'button' : undefined}>
                    {it.badge && <span className={`pri ${/^[SABC]$/.test(it.badge) ? 'pri-' + it.badge : 'pri-cand'}`}>{it.badge}</span>}
                    <div><div className="task-title">{it.text}</div>{it.sub && <div className="dim small">{it.sub}</div>}</div>
                  </div>
                  {it.evidence && it.evidence.length > 0 && <button className="link" onClick={() => toggle(k)}>{open.has(k) ? '根拠を閉じる' : '根拠のLINEを見る'}</button>}
                  {open.has(k) && it.evidence && <Evidence ids={it.evidence} />}
                </div>
              );
            })}
          </div>
        ))}
        {!ans.sections.length && <div className="empty">該当するものはありません</div>}
        {ans.note && <div className="note" data-testid="ans-note">{ans.note}</div>}
      </Section>
    )}
  </>);
}

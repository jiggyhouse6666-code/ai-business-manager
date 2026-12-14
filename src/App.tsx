import { StoreProvider, useStore } from './store';
import type { View } from './store';
import Dashboard from './views/Dashboard';
import TasksView from './views/TasksView';
import SecretaryView from './views/SecretaryView';
import CalendarView from './views/CalendarView';
import ImportView from './views/ImportView';
import SettingsView from './views/SettingsView';
import { TaskModal, EventModal } from './modals';

const TABS: [View, string, string][] = [['home', 'ホーム', '⌂'], ['tasks', 'タスク', '☑'], ['secretary', '秘書', '✦'], ['calendar', '予定', '▦'], ['import', '読込', '⇪'], ['settings', '設定', '⚙']];

function Shell() {
  const { nav, go, ready, busyMsg, toastMsg, tasks, events } = useStore();
  const cands = tasks.filter(t => t.state === 'candidate').length + events.filter(e => e.state === 'candidate').length;
  const v = nav.view;
  return (
    <div className="app">
      <nav className="tabs" aria-label="メニュー">
        <div className="brand"><b>AI</b> BUSINESS MANAGER</div>
        {TABS.map(([k, l, ic]) => (
          <button key={k} className={`tab ${v === k ? 'on' : ''}`} onClick={() => go(k)} data-testid={`tab-${k}`} aria-current={v === k ? 'page' : undefined}>
            <span className="ic">{ic}</span><span>{l}</span>{k === 'tasks' && cands > 0 && <i className="badge">{cands}</i>}
          </button>
        ))}
      </nav>
      <main className="main">
        <header className="top"><h1>{TABS.find(t => t[0] === v)![1] === 'ホーム' ? 'AI BUSINESS MANAGER' : TABS.find(t => t[0] === v)![1]}</h1></header>
        {!ready ? <div className="empty">読み込み中…</div> : (
          <div className="view" key={v}>
            {v === 'home' && <Dashboard />}{v === 'tasks' && <TasksView />}{v === 'secretary' && <SecretaryView />}
            {v === 'calendar' && <CalendarView />}{v === 'import' && <ImportView />}{v === 'settings' && <SettingsView />}
          </div>
        )}
      </main>
      <TaskModal /><EventModal />
      {busyMsg && <div className="busy" role="status"><div className="spin" /><div>{busyMsg}</div></div>}
      {toastMsg && <div className="toast" role="status" data-testid="toast">{toastMsg}</div>}
    </div>
  );
}
export default function App() { return <StoreProvider><Shell /></StoreProvider>; }

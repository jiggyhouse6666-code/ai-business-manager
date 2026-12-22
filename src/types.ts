export type Msg = {
  id: string; group: string; ts: number; ord: number; sender: string; text: string;
  sys: boolean;            // スタンプ・写真・入退室などの本文なし行(抽出の対象外)
  importId: string; demo?: boolean;
};
export type Kind = 'mine' | 'delegated' | 'check' | 'reply' | 'decision';
export type Status = 'todo' | 'doing' | 'waiting_other' | 'waiting_me' | 'done' | 'hold';
export type Pri = 'S' | 'A' | 'B' | 'C';
export type State = 'candidate' | 'active' | 'rejected';
export type Source = 'rule' | 'claude' | 'manual';
export type InferKey = 'kind' | 'due' | 'pri' | 'owner' | 'status';

export type Task = {
  id: string; title: string; kind: Kind; status: Status;
  pri?: Pri;               // 手動で決めた優先度(なければ自動)
  urgent?: boolean;        // 「至急」などの語があった
  toMe?: boolean;          // あなた宛(メンション・名前を呼ばれた発言)
  due?: number | null;     // 期限(ms)
  dueHasTime?: boolean;
  owner?: string; requester?: string; group: string;
  evidence: string[];      // 根拠のメッセージID
  state: State; source: Source;
  inferred: InferKey[];    // 推測で決めた項目(本人が直すと外れる)
  confidence: number; reasons: string[];
  srcTs?: number;          // 元メッセージの日時
  note?: string; edited?: boolean;
  createdAt: number; updatedAt: number; demo?: boolean;
};
export type Ev = {
  id: string; title: string; start: number; end?: number; allDay: boolean;
  group?: string; evidence: string[]; state: State; source: Source;
  note?: string; createdAt: number; demo?: boolean;
};
export type ImportRec = {
  id: string; fileName: string; group: string; at: number;
  added: number; dup: number; total: number; from: number; to: number; demo?: boolean;
};
export type Settings = { myNames: string[]; bossNames: string[]; lastBackup?: number; lastExport?: { at: number; map: Record<string, string> }; liveUrl?: string; liveKey?: string; liveLast?: number };
export const DEFAULT_SETTINGS: Settings = { myNames: [], bossNames: [] };

export const KIND_LABEL: Record<Kind, string> = {
  mine: '自分がやる', delegated: '依頼した', check: '依頼・要確認', reply: '要返信', decision: '決定事項'
};
export const STATUS_LABEL: Record<Status, string> = {
  todo: '未着手', doing: '対応中', waiting_other: '他人の対応待ち', waiting_me: '自分の確認待ち', done: '完了', hold: '保留'
};
export const PRI_LABEL: Record<Pri, string> = { S: '今すぐ', A: '今日中', B: '今週中', C: '期限なし' };

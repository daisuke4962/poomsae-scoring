import { useEffect, useState } from 'react';
import type { ErrorCode } from '@poomsae-scoring/shared';

// Every on-screen string for the three pages. To add a language, copy `en`, translate it, and add it
// to DICTS and LANG_NAMES; the `Dict` type makes the compiler list anything left untranslated.
// Official WT terms (Shi-jak, Ba-ro, Gam-jeom) and poomsae names keep their romanized form.

const en = {
  appTitle: 'Poomsae Scoring',
  language: 'Language',
  connected: 'Connected',
  notConnected: 'Not connected',
  version: 'Version {v}',

  errProtocol: 'This page is out of date. Reload it.',
  errSession: 'This link is from another session. Scan the QR code again.',
  errLocalOnly: 'This page opens only on the host PC.',
  errName: 'Enter your name.',
  errBadSheet: 'That score could not be accepted. Check it and send again.',
  errNotOpen: 'Scoring is not open for this athlete.',
  errAlreadySent: 'A score was already sent from this seat. Ask the host to correct it.',

  accuracy: 'Accuracy',
  presentation: 'Presentation',
  items: ['Speed and power', 'Rhythm and tempo', 'Expression of energy'],
  score: 'Score',
  deduction: 'Deductions',
  seat: 'Seat',
  judge: 'Judge',

  // judge: joining
  joinTitle: 'Join as a judge',
  joinHelp: 'Enter your name. The host approves you once, and this phone is remembered.',
  name: 'Name',
  affiliation: 'Affiliation (prefecture, club)',
  join: 'Join',
  pending: 'Waiting for the host to approve you.',
  rejected: 'The host did not approve this phone. Ask the host.',
  offPanel: 'You are not on the panel right now. Please wait.',
  onPanel: 'You sit as {seat}. Waiting for the next athlete.',
  lockHint: 'Turn off auto-lock on this phone, so the screen stays on while you score.',

  // judge: scoring
  nextAthlete: 'Next athlete',
  readyBtn: 'Ready',
  readyWait: 'Ready. Waiting for Shi-jak.',
  minor: '−0.1',
  major: '−0.3',
  restart: 'Restart −0.6',
  undoLast: 'Undo last',
  pressCount: '{n} deductions',
  chooseAll: 'Choose all three presentation items',
  review: 'Review',
  checkTitle: 'Check before sending',
  back: 'Back to edit',
  send: 'Send',
  sentWait: 'Sent. Waiting for the other judges.',
  allIn: 'All scores are in. Waiting for the next athlete.',
  yourScore: 'Your score',
  unsent: '{n} not sent yet',

  // host
  hostTitle: 'Host',
  joinCard: 'Judges join here',
  hostJoinHelp: 'Judges scan this on a phone connected to the same Wi-Fi as this PC.',
  otherAddress: 'If phones cannot connect, try another network:',
  noAddress: 'This PC has no network address. Connect it to the router.',
  judgesCard: 'Judges',
  noJudges: 'No judges yet.',
  approve: 'Approve',
  turnAway: 'Turn away',
  statusPending: 'waiting for approval',
  statusApproved: 'approved',
  statusRejected: 'turned away',
  online: 'online',
  offline: 'offline',
  panelCard: 'Panel',
  panelSize: '{n} judges',
  chooseJudge: '— choose —',
  panelLocked: 'The panel is fixed until this performance is over.',
  perfCard: 'Performance',
  athlete: 'Athlete',
  poomsae: 'Poomsae',
  announce: 'Send to the panel',
  fillPanel: 'Put an approved judge in every seat first.',
  readyCount: '{n} of {total} ready',
  start: 'Shi-jak (start)',
  sentCount: '{n} of {total} sent',
  cancel: 'Cancel this performance',
  confirmCancel: 'Cancel {athlete}? Scores sent so far are discarded.',
  resultCard: 'Result',
  droppedNote: 'Struck-through scores are the highest and lowest, left out of the average.',
  meanNote: 'Three judges: a plain average of all scores.',
  next: 'Next athlete',
  historyCard: 'Earlier performances',
  openDisplay: 'Open the results screen',

  // display
  scoringNow: 'Scoring… {n} / {total}',
  waitingNext: 'Waiting for the next athlete',
};

export type Dict = typeof en;

const ja: Dict = {
  appTitle: 'Poomsae Scoring',
  language: '言語',
  connected: '接続中',
  notConnected: '未接続',
  version: 'バージョン {v}',

  errProtocol: 'このページは古くなっています。再読み込みしてください。',
  errSession: '別の回のリンクです。QR コードを読み直してください。',
  errLocalOnly: 'このページはホストのパソコンでだけ開けます。',
  errName: '名前を入れてください。',
  errBadSheet: 'その点数は受け付けられませんでした。確かめて送り直してください。',
  errNotOpen: 'この選手の採点は受け付けていません。',
  errAlreadySent: 'この席の点数はもう送られています。訂正はホストに頼んでください。',

  accuracy: '正確性',
  presentation: '表現',
  items: ['スピードとパワー', 'リズムとテンポ', '気の表現'],
  score: '得点',
  deduction: '減点',
  seat: '席',
  judge: '審判',

  joinTitle: '審判として参加',
  joinHelp: '名前を入れてください。ホストが一度承認すれば、このスマホは覚えられます。',
  name: '名前',
  affiliation: '所属（都道府県・道場など）',
  join: '参加',
  pending: 'ホストの承認を待っています。',
  rejected: 'このスマホは承認されませんでした。ホストに確認してください。',
  offPanel: '今はパネルに入っていません。お待ちください。',
  onPanel: '{seat} の席です。次の選手を待っています。',
  lockHint: '採点中に画面が消えないよう、このスマホの自動ロックを切ってください。',

  nextAthlete: '次の選手',
  readyBtn: '準備OK',
  readyWait: '準備OK。Shi-jak を待っています。',
  minor: '−0.1',
  major: '−0.3',
  restart: 'やり直し −0.6',
  undoLast: '1つ取り消す',
  pressCount: '減点 {n} 回',
  chooseAll: '表現の3項目をすべて選んでください',
  review: '確認へ',
  checkTitle: '送信の前に確かめてください',
  back: '戻って直す',
  send: '送信',
  sentWait: '送信しました。ほかの審判を待っています。',
  allIn: '全員の点数がそろいました。次の選手を待っています。',
  yourScore: 'あなたの点数',
  unsent: '未送信 {n}',

  hostTitle: 'ホスト',
  joinCard: '審判の参加',
  hostJoinHelp: '審判は、このパソコンと同じ Wi-Fi につないだスマホでこれを読み取ります。',
  otherAddress: 'つながらないときは、別のネットワークを試してください：',
  noAddress: 'このパソコンにネットワークのアドレスがありません。ルーターにつないでください。',
  judgesCard: '審判',
  noJudges: 'まだ審判はいません。',
  approve: '承認',
  turnAway: '断る',
  statusPending: '承認待ち',
  statusApproved: '承認済み',
  statusRejected: '断った',
  online: '接続中',
  offline: '切断',
  panelCard: 'パネル',
  panelSize: '{n}人制',
  chooseJudge: '— 選ぶ —',
  panelLocked: 'この演技が終わるまでパネルは変えられません。',
  perfCard: '演技',
  athlete: '選手',
  poomsae: 'プムセ',
  announce: 'パネルに送る',
  fillPanel: '先に、すべての席に承認済みの審判を入れてください。',
  readyCount: '準備OK {n} / {total}',
  start: 'Shi-jak（開始）',
  sentCount: '送信済み {n} / {total}',
  cancel: 'この演技を取り消す',
  confirmCancel: '{athlete} を取り消しますか？ 送られた点数は捨てられます。',
  resultCard: '結果',
  droppedNote: '取り消し線は、平均から除いた最高点と最低点です。',
  meanNote: '3人制：全員の点数をそのまま平均しています。',
  next: '次の選手へ',
  historyCard: 'これまでの演技',
  openDisplay: '結果画面を開く',

  scoringNow: '採点中… {n} / {total}',
  waitingNext: '次の選手を待っています',
};

const DICTS = { en, ja } satisfies Record<string, Dict>;
export type Lang = keyof typeof DICTS;
export const LANG_NAMES: Record<Lang, string> = { en: 'English', ja: '日本語' };

const STORAGE_KEY = 'ps.lang';
function loadLang(): Lang {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v && v in DICTS) return v as Lang;
  } catch { /* private mode */ }
  return navigator.language.toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

export function useLang() {
  const [lang, setLangState] = useState<Lang>(loadLang);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const setLang = (l: Lang) => {
    setLangState(l);
    try { localStorage.setItem(STORAGE_KEY, l); } catch { /* not remembered */ }
  };
  return { lang, setLang, t: DICTS[lang] };
}

export function fmt(s: string, vars: Record<string, string | number> = {}): string {
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export function errorText(t: Dict, code: ErrorCode): string {
  const map: Record<ErrorCode, string> = {
    protocol: t.errProtocol, session: t.errSession, localOnly: t.errLocalOnly, name: t.errName,
    badSheet: t.errBadSheet, notOpen: t.errNotOpen, alreadySent: t.errAlreadySent,
  };
  return map[code];
}

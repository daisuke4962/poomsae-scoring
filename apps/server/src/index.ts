// The host PC's server. Serves the judges' scoring page over the venue's router (and, online, through
// a Cloudflare quick tunnel to judges anywhere), keeps the judges,
// the panel, the categories and the performance in hand, adds up the scores once the whole panel has
// sent, and ranks each category.
//
// Every change is also written to the tournament's record on disk (store.ts). On start the latest
// record is replayed, so after a crash or a restart the host carries on where it stopped, and the
// judges' phones reconnect by themselves (the session code is part of the record).
import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { detectPrimaryIPv4, isLoopback, lanCandidates } from './net.ts';
import { Store, type Line, type PracticeEntry as PracticeLine, type SavedSeat } from './store.ts';
import { Tunnel, viaTunnel, type TunnelStatus } from './tunnel.ts';
import { practiceCsv, rankingCsv, resultsCsv, type CsvLang } from './csv.ts';
import { CourtFlowLink } from './courtflow.ts';
import {
  PROTOCOL_VERSION, DEFAULT_SETTINGS, PANEL_SIZES,
  droppedIndices, drawOrder, isValidSheet, methodFor, presentationOf, rankCategory, recorderTotal, scorePerformance, seatsFor,
  showPoints, slotsFor, videoOf, diffOf, itemSpreads, letterOf, meanOf, parseOfficial, spreadOf, summarize, compare,
  OFFICIAL_ACCURACY_MAX, OFFICIAL_PRESENTATION_MAX, cfCategory, cfSig, cfWanted, parseStaffLink,
  type Category, type CategoryInput, type CategoryView, type ClientMessage, type DisplayView, type ErrorCode, type HostView,
  type JoinAddress, type JudgeInfo, type JudgeStatus, type JudgeView, type PanelMethod, type PanelSize, type Performance,
  type PerformanceScore, type Phase, type RecorderDeductions, type ResultView, type Seat, type ServerMessage, type Settings,
  type Sheet, type Showing, type SlotDetail, type TunnelInfo,
  type Mode, type Official, type PracticeDisplay, type PracticeDisplayView, type PracticeEntry, type PracticeView,
} from '@poomsae-scoring/shared';

const PORT = Number(process.env.PORT || 8788);
// Bundled into the desktop app there is no import.meta; everything it needs comes from the environment.
const HERE = import.meta.url ? dirname(fileURLToPath(import.meta.url)) : process.cwd();
const ROOT = join(HERE, '..', '..', '..');
const WEB_DIST = process.env.PS_WEB_DIST || join(ROOT, 'apps', 'web', 'dist');
const DATA_DIR = process.env.PS_DATA_DIR || join(ROOT, 'data');
const APP_VERSION = process.env.PS_APP_VERSION || readVersion() || 'dev';
// The online link's program. The installer carries it; run from source, it is expected in apps/desktop/vendor.
const CLOUDFLARED = process.env.PS_CLOUDFLARED || join(ROOT, 'apps', 'desktop', 'vendor', 'cloudflared.exe');
function readVersion(): string | null {
  try { return JSON.parse(readFileSync(join(ROOT, 'apps', 'desktop', 'package.json'), 'utf8')).version ?? null; } catch { return null; }
}

// A 4-digit code in the judges' link, so a page left open from another event cannot join this one.
// Kept in the record, so the same QR code still works after a restart.
const newSession = () => String(randomInt(1000, 10000));
let SESSION = newSession();
let PRIMARY_IP: string | null = null;

const store = new Store(DATA_DIR);
// Practice keeps its own record, apart from the tournament's.
const practiceStore = new Store<PracticeLine>(DATA_DIR, 'practice');

// ---------- state ----------

interface Judge {
  id: string;
  keyHash: string;                             // of the phone's own secret, so a forwarded link cannot score
  name: string;
  affiliation: string;
  status: JudgeStatus;
  ws: WebSocket | null;
  remote: boolean;                             // on its latest connection, came in through the online link
}
const judges = new Map<string, Judge>();
const judgeByKey = new Map<string, string>();   // key hash -> judge id
// Only a hash of each phone's key goes into the record.
const hashKey = (key: string) => createHash('sha256').update(key).digest('hex').slice(0, 32);
const saveJudge = (j: Judge) =>
  store.append({ t: 'judge', id: j.id, keyHash: j.keyHash, name: j.name, affiliation: j.affiliation, status: j.status });

let panel: { size: PanelSize; judgeIds: (string | null)[] } = { size: 5, judgeIds: Array(5).fill(null) };

let settings: Settings = { ...DEFAULT_SETTINGS };
const categories: Category[] = [];

interface Sent { sheet: Sheet; judgeId: string; judgeName: string; submitId: string; byHost: boolean }

/** A performance from the moment it is called. Once every seat has sent, it is also kept in `done`. */
interface Current {
  p: Performance;
  phase: Phase;
  seats: Seat[];
  judgeAt: Map<Seat, string>;                  // the panel as it stood when the athlete was called
  method: PanelMethod;
  ready: Set<Seat>;
  sent: Map<Seat, Sent>;
  startedAt: number | null;
  endedAt: number | null;
  recorder: RecorderDeductions;
  result: ResultView | null;
  score: PerformanceScore | null;
  rev: number;                                 // how many times the result has been written
  history: SlotDetail['revisions'];
}
let current: Current | null = null;

/** Scored performances, by category and slot ("categoryId/slot"). */
const done = new Map<string, Current>();
const doneKey = (categoryId: string, slot: string) => `${categoryId}/${slot}`;

let showing: Showing = { kind: 'performance' };

// ---------- practice ----------
// Scoring along with an official stream and comparing with the panel. Anyone approved takes part;
// there are no seats. The newest performance is the one being scored.

let mode: Mode = 'tournament';

interface PracticeSent { judgeName: string; sheet: Sheet; late: boolean; submitId: string; at: string }
interface PracticeItem {
  id: string;
  athlete: string;
  poomsae: string;
  closed: boolean;
  official: Official | null;
  sent: Map<string, PracticeSent>;             // by judge id
}
const items: PracticeItem[] = [];
const currentItem = (): PracticeItem | null => items[items.length - 1] ?? null;
// Off at every start, like the mode: whether practice goes up on the results screen is the host's call each time.
let practiceDisplay: PracticeDisplay = { on: false, anonymous: false, showing: 'item' };

function practiceEntries(): PracticeEntry[] {
  return items.flatMap(it => (it.official
    ? [...it.sent].map(([judgeId, s]) => ({ judgeId, judgeName: s.judgeName, itemId: it.id, diff: diffOf(s.sheet, it.official!) }))
    : []));
}

function practiceView(): PracticeView {
  const entries = practiceEntries();
  return {
    display: practiceDisplay,
    record: practiceStore.name,
    items: items.map((it, i) => ({
      id: it.id, n: i + 1, athlete: it.athlete, poomsae: it.poomsae, state: it.closed ? 'closed' : 'open', official: it.official,
      sentIds: [...it.sent.keys()],
      // Nobody's score is shown while the performance is still being scored.
      rows: it.closed
        ? [...it.sent].map(([judgeId, s]) => ({
          judgeId, judgeName: s.judgeName, sheet: s.sheet, late: s.late, diff: it.official ? diffOf(s.sheet, it.official) : null,
        }))
        : [],
    })),
    summary: summarize(entries),
    spreads: itemSpreads(entries),
  };
}

/** Practice on the results screen. Nobody's score shows until the official one is in. */
function practiceDisplayView(): PracticeDisplayView | null {
  if (!practiceDisplay.on) return null;
  // As A, B, C … the letters follow who first sent in this practice, so they stay put all along.
  const order: string[] = [];
  for (const it of items) for (const id of it.sent.keys()) if (!order.includes(id)) order.push(id);
  const nameOf = (id: string, name: string) => (practiceDisplay.anonymous ? letterOf(order.indexOf(id)) : name);
  const it = currentItem();
  const rows = it?.official
    ? [...it.sent].map(([id, x]) => ({ name: nameOf(id, x.judgeName), sheet: x.sheet, late: x.late, diff: diffOf(x.sheet, it.official!) }))
      .sort((a, b) => compare(spreadOf(a.diff), spreadOf(b.diff)) || a.name.localeCompare(b.name))
    : [];
  // Taking part: approved and here, or already sent.
  const here = new Set([...judges.values()].filter(j => j.status === 'approved' && j.ws).map(j => j.id));
  for (const id of it?.sent.keys() ?? []) here.add(id);
  return {
    showing: practiceDisplay.showing,
    item: it && {
      n: items.length, athlete: it.athlete, poomsae: it.poomsae, state: it.closed ? 'closed' : 'open',
      sentCount: it.sent.size, total: here.size,
      official: it.official,
      rows,
      mean: it.official ? meanOf([...it.sent.values()].map(x => x.sheet), it.official) : null,
    },
    summary: summarize(practiceEntries()).map(x => ({
      name: nameOf(x.judgeId, x.judgeName), count: x.count, accuracy: x.accuracy, presentation: x.presentation, spread: x.spread,
    })),
  };
}

function judgePractice(j: Judge): JudgeView['practice'] {
  if (mode !== 'practice') return null;
  const it = currentItem();
  const mine = it?.sent.get(j.id);
  return {
    item: it && { id: it.id, n: items.length, athlete: it.athlete, poomsae: it.poomsae, state: it.closed ? 'closed' : 'open' },
    sent: mine?.sheet ?? null,
    late: !!mine?.late,
    official: it?.official ?? null,
    diff: mine && it?.official ? diffOf(mine.sheet, it.official) : null,
    summary: summarize(practiceEntries().filter(e => e.judgeId === j.id))[0] ?? null,
  };
}

function replayPractice(lines: PracticeLine[]) {
  for (const e of lines) {
    const it = 'itemId' in e ? items.find(x => x.id === e.itemId) : undefined;
    switch (e.t) {
      case 'item': items.push({ id: e.id, athlete: e.athlete, poomsae: e.poomsae, closed: false, official: null, sent: new Map() }); break;
      case 'psheet': it?.sent.set(e.judgeId, { judgeName: e.judgeName, sheet: e.sheet, late: e.late, submitId: '', at: (e as { at?: string }).at ?? '' }); break;
      case 'close': if (it) it.closed = true; break;
      case 'official': if (it) { it.official = { accuracy: e.accuracy, presentation: e.presentation }; it.closed = true; } break;
    }
  }
}

function closeItem(it: PracticeItem) {
  if (it.closed) return;
  it.closed = true;
  practiceStore.append({ t: 'close', itemId: it.id });
}

const hosts = new Set<WebSocket>();
const displays = new Set<WebSocket>();

const newId = (bytes = 6) => randomBytes(bytes).toString('hex');
const clean = (v: unknown, max = 60) => String(v ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);

// ---------- views ----------

let addressCache: { key: string; list: JoinAddress[] } | null = null;
async function joinAddresses(): Promise<JoinAddress[]> {
  const list = lanCandidates(PRIMARY_IP);
  const key = list.map(c => c.address).join(',');
  if (addressCache?.key === key) return addressCache.list;
  const out = await Promise.all(list.map(async c => {
    const url = `http://${c.address}:${PORT}/judge/?s=${SESSION}`;
    return { ...c, url, qr: await QRCode.toDataURL(url, { margin: 1, width: 640 }) };
  }));
  addressCache = { key, list: out };
  return out;
}

const judgeInfo = (j: Judge): JudgeInfo =>
  ({ id: j.id, name: j.name, affiliation: j.affiliation, status: j.status, connected: !!j.ws, remote: j.remote });

// ---------- online link ----------

// Off at every start: the address is new each time, so the host turns it on and sends the new link.
let online = false;
let tunnelQr: { url: string; qr: string } | null = null;
async function tunnelInfo(): Promise<TunnelInfo> {
  const s = tunnel.status;
  const url = s.url ? `${s.url}/judge/?s=${SESSION}` : null;
  if (url && tunnelQr?.url !== url) tunnelQr = { url, qr: await QRCode.toDataURL(url, { margin: 1, width: 640 }) };
  return { state: s.state, url, qr: url && tunnelQr ? tunnelQr.qr : null, error: s.error };
}
const tunnel = new Tunnel(CLOUDFLARED, PORT, (s: TunnelStatus) => {
  console.log(`online link: ${s.state}${s.url ? ' ' + s.url : ''}${s.error ? ' (' + s.error + ')' : ''}`);
  void pushAll();
});
/** Turning online on again after a failure is how the host says "try again". */
function setOnline(on: boolean) {
  online = on;
  if (on) { if (tunnel.status.state === 'error') tunnel.stop(); tunnel.start(); } else tunnel.stop();
}
// The tunnel is a separate program: it must never outlive this one. The desktop shell calls this on
// quit, and the exit handler covers a server run from the terminal.
const shutdown = () => tunnel.stop();
(globalThis as { __psShutdown?: () => void }).__psShutdown = shutdown;
process.on('exit', shutdown);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { shutdown(); process.exit(0); });

const started = (c: Category) =>
  current?.p.categoryId === c.id || [...done.keys()].some(k => k.startsWith(`${c.id}/`));

function scoresOf(c: Category): Map<string, PerformanceScore> {
  const m = new Map<string, PerformanceScore>();
  for (const [k, d] of done) if (k.startsWith(`${c.id}/`) && d.score) m.set(d.p.slot, d.score);
  return m;
}

const rankingOf = (c: Category) => rankCategory(c, scoresOf(c), settings.combine);

// Court Flow (the HQ app): categories read in from it send their scores back.
const courtFlow = new CourtFlowLink(DATA_DIR, () => categories, rankingOf, () => void pushAll());
let cfWantedSig = '';
/** Sends to Court Flow straight away when a linked category's scores or places have changed. */
function cfKick() {
  if (!courtFlow.config) return;
  const sig = JSON.stringify(categories.filter(c => c.cf).map(c => cfWanted(c, rankingOf(c))));
  if (sig !== cfWantedSig) { cfWantedSig = sig; courtFlow.soon(); }
}
/** Whether Court Flow's athletes or order for a linked category differ from what was read in. */
function cfChanged(c: Category): boolean {
  if (!c.cf || !courtFlow.cf) return false;
  const x = cfCategory(courtFlow.cf, c.cf.catId);
  return !!x && cfSig(x.athletes) !== c.cf.sig;
}

function categoryView(c: Category): CategoryView {
  const byId = new Map(c.athletes.map(a => [a.id, a]));
  return {
    ...c,
    started: started(c),
    slots: slotsFor(c).map(sl => {
      const d = done.get(doneKey(c.id, sl.key));
      const isCurrent = current?.p.categoryId === c.id && current.p.slot === sl.key && current.phase !== 'done';
      return {
        ...sl,
        athlete: byId.get(sl.athleteId)?.name ?? '?',
        affiliation: byId.get(sl.athleteId)?.affiliation ?? '',
        state: isCurrent ? 'current' : d ? 'done' : 'waiting',
        final: d?.result?.final ?? null,
        detail: d ? { seats: savedSeats(d), recorder: d.recorder, revisions: d.history } : null,
      };
    }),
    ranking: rankingOf(c),
    cfChanged: cfChanged(c),
  };
}

const timingOf = (c: Current) => ({ startedAt: c.startedAt, endedAt: c.endedAt, limit: settings.timeLimit });

async function hostView(): Promise<HostView> {
  return {
    mode,
    practice: practiceView(),
    appVersion: APP_VERSION,
    session: SESSION,
    addresses: await joinAddresses(),
    online,
    tunnel: await tunnelInfo(),
    judges: [...judges.values()].map(judgeInfo),
    panel: { size: panel.size, seats: seatsFor(panel.size).map((seat, i) => ({ seat, judgeId: panel.judgeIds[i] ?? null })) },
    settings,
    categories: categories.map(categoryView),
    performance: current && {
      ...current.p,
      video: settings.live ? null : current.p.video,
      phase: current.phase,
      seats: current.seats,
      readySeats: current.seats.filter(s => current!.ready.has(s)),
      sentSeats: current.seats.filter(s => current!.sent.has(s)),
      timing: timingOf(current),
      recorder: current.recorder,
      result: current.result,
    },
    showing,
    record: store.name,
    courtFlow: courtFlow.view(),
  };
}

function judgeView(j: Judge): JudgeView {
  const seatNow = current ? [...current.judgeAt].find(([, id]) => id === j.id)?.[0] ?? null : null;
  const panelSeat = seatsFor(panel.size)[panel.judgeIds.indexOf(j.id)] ?? null;
  const sent = seatNow && current ? current.sent.get(seatNow) : undefined;
  return {
    me: { id: j.id, name: j.name, affiliation: j.affiliation, status: j.status },
    seat: seatNow ?? panelSeat,
    performance: current && seatNow && mode === 'tournament'
      ? { ...current.p, video: settings.live ? null : current.p.video, phase: current.phase, playback: settings.playback, startedAt: current.startedAt } : null,
    // A live stream replaces the performances' own videos.
    live: j.status === 'approved' && settings.live ? videoOf(settings.live) : null,
    ready: !!(current && seatNow && current.ready.has(seatNow)),
    sent: sent ? sent.sheet : null,
    serverNow: Date.now(),
    practice: judgePractice(j),
  };
}

function displayView(): DisplayView {
  if (mode === 'practice') return { tournament: settings.name, practice: practiceDisplayView(), performance: null, result: null, ranking: null };
  const sh = showing;
  const cat = sh.kind === 'ranking' ? categories.find(c => c.id === sh.categoryId) : undefined;
  if (cat) {
    return { tournament: settings.name, practice: null, performance: null, result: null, ranking: { category: cat.name, poomsae: cat.poomsae, rows: rankingOf(cat) } };
  }
  return {
    tournament: settings.name,
    practice: null,
    performance: current && { ...current.p, phase: current.phase, seats: current.seats, sentCount: current.sent.size, timing: timingOf(current) },
    result: current?.result ?? null,
    ranking: null,
  };
}

function send(ws: WebSocket, msg: ServerMessage) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

/** Every screen is shown where things stand after each change. */
async function pushAll() {
  cfKick();
  const hv = await hostView();
  for (const ws of hosts) send(ws, { type: 'host', view: hv });
  const dv = displayView();
  for (const ws of displays) send(ws, { type: 'display', view: dv });
  for (const j of judges.values()) if (j.ws) send(j.ws, { type: 'judge', view: judgeView(j) });
}

// ---------- scoring ----------

/** Over the time limit: the recorder's −0.3 for time is ticked, and the host can untick it. */
function stopTimer(c: Current) {
  if (c.startedAt === null || c.endedAt !== null) return;
  c.endedAt = Date.now();
  if (c.endedAt - c.startedAt > settings.timeLimit * 1000) c.recorder = { ...c.recorder, time: true };
}

/** Adds up the panel and the recorder. Called when the last seat sends, and again if the recorder changes. */
function score(c: Current) {
  const sheets = c.seats.map(s => c.sent.get(s)!.sheet);
  const sc = scorePerformance(sheets, c.method, c.recorder);
  const dropA = droppedIndices(sheets.map(s => s.accuracy), c.method);
  const dropP = droppedIndices(sheets.map(presentationOf), c.method);
  const mark = (d: { low: number; high: number } | null, i: number) => (!d ? null : d.high === i ? 'high' : d.low === i ? 'low' : null);
  c.score = sc;
  c.result = {
    method: c.method,
    seats: c.seats.map((seat, i) => {
      const s = c.sent.get(seat)!;
      return {
        seat,
        judgeName: s.judgeName,
        accuracy: s.sheet.accuracy,
        presentation: presentationOf(s.sheet),
        items: s.sheet.presentation,
        droppedAccuracy: mark(dropA, i),
        droppedPresentation: mark(dropP, i),
        byHost: s.byHost,
      };
    }),
    accuracy: sc.accuracy,
    presentation: sc.presentation,
    deduction: sc.deduction,
    final: sc.final,
  };
}

const savedSeats = (c: Current): SavedSeat[] => c.seats.map(seat => {
  const s = c.sent.get(seat)!;
  return { seat, judgeId: s.judgeId, judgeName: s.judgeName, sheet: s.sheet, byHost: s.byHost };
});

/** Writes the result as it now stands: a new revision, the earlier ones staying in the record. */
function saveResult(c: Current, change: 'scored' | 'corrected') {
  c.rev += 1;
  store.append({
    t: 'result', rev: c.rev, change, performance: c.p, method: c.method, seats: savedSeats(c), recorder: c.recorder,
    startedAt: c.startedAt, endedAt: c.endedAt,
  });
  c.history.push({ at: new Date().toISOString(), change, final: c.result!.final });
}

function finish(c: Current) {
  stopTimer(c);
  score(c);
  c.phase = 'done';
  done.set(doneKey(c.p.categoryId, c.p.slot), c);
  saveResult(c, 'scored');
  const sc = c.score!;
  console.log(`  result ${c.p.athlete} (${c.p.poomsae}): ${showPoints(sc.final)}`
    + `  accuracy ${showPoints(sc.accuracy)}  presentation ${showPoints(sc.presentation)}`
    + (sc.deduction ? `  recorder -${showPoints(sc.deduction)}` : ''));
}

// ---------- the tournament ----------

const POOMSAE_MAX = 2;

function categoryFrom(input: CategoryInput | undefined): Omit<Category, 'id' | 'reruns'> | null {
  if (!input) return null;
  const name = clean(input.name, 60);
  const poomsae = (Array.isArray(input.poomsae) ? input.poomsae : []).map(p => clean(p, 40)).filter(Boolean).slice(0, POOMSAE_MAX);
  const order = input.order === 'byRound' ? 'byRound' : 'byAthlete';
  const athletes = (Array.isArray(input.athletes) ? input.athletes : [])
    .map(a => ({ id: newId(4), name: clean(a?.name, 60), affiliation: clean(a?.affiliation, 60) }))
    .filter(a => a.name)
    .slice(0, 300);
  if (!name || poomsae.length === 0) return null;
  return { name, poomsae, order, athletes };
}

function settingsFrom(v: Partial<Settings> | undefined): Settings {
  const next = { ...settings };
  if (!v) return next;
  if (typeof v.name === 'string') next.name = clean(v.name, 80);
  if (v.threeJudge === 'mean' || v.threeJudge === 'trimmed') next.threeJudge = v.threeJudge;
  if (v.combine === 'average' || v.combine === 'sum') next.combine = v.combine;
  if (Number.isFinite(v.timeLimit)) next.timeLimit = Math.min(600, Math.max(10, Math.round(Number(v.timeLimit))));
  if (v.playback === 'host' || v.playback === 'self') next.playback = v.playback;
  if (typeof v.live === 'string') {
    const link = clean(v.live, 300);
    if (link === '' || videoOf(link)) next.live = link;
  }
  return next;
}

const saveCategory = (c: Category) => store.append({ t: 'category', category: c });

const recorderFrom = (r: RecorderDeductions | undefined): RecorderDeductions =>
  ({ time: !!r?.time, boundary: Math.min(20, Math.max(0, Math.floor(Number(r?.boundary) || 0))) });

const sheetFrom = (v: Sheet | undefined): Sheet | null =>
  v && isValidSheet(v) ? { accuracy: v.accuracy, presentation: [...v.presentation] as Sheet['presentation'] } : null;

/**
 * Editing a category gives its athletes new ids. Their videos follow them, matched by name and
 * affiliation (an athlete removed in the edit loses theirs; re-performances are cleared by the edit anyway).
 */
function carryVideos(c: Category, next: { id: string; name: string; affiliation: string }[]): Record<string, string> {
  if (!c.videos) return {};
  const idOf = new Map(next.map(a => [`${a.name}\u0000${a.affiliation}`, a.id]));
  const out: Record<string, string> = {};
  for (const [key, link] of Object.entries(c.videos)) {
    const [oldId, rest] = key.split(':');
    const was = c.athletes.find(a => a.id === oldId);
    const id = was && idOf.get(`${was.name}\u0000${was.affiliation}`);
    if (id && rest !== 'r') out[`${id}:${rest}`] = link;
  }
  return out;
}

// ---------- the record ----------

/** Puts the state back as the record left it. A performance under way when it stopped is called again. */
function replay(lines: Line[]) {
  let scored = 0;
  for (const e of lines) {
    switch (e.t) {
      case 'tournament': SESSION = e.session; break;
      case 'settings': settings = { ...DEFAULT_SETTINGS, ...e.settings }; break;
      case 'category': {
        const i = categories.findIndex(c => c.id === e.category.id);
        if (i >= 0) categories[i] = e.category; else categories.push(e.category);
        break;
      }
      case 'categoryDeleted': {
        const i = categories.findIndex(c => c.id === e.id);
        if (i >= 0) categories.splice(i, 1);
        for (const k of [...done.keys()]) if (k.startsWith(`${e.id}/`)) done.delete(k);
        break;
      }
      case 'judge': {
        const j = judges.get(e.id);
        if (j) Object.assign(j, { name: e.name, affiliation: e.affiliation, status: e.status });
        else judges.set(e.id, { id: e.id, keyHash: e.keyHash, name: e.name, affiliation: e.affiliation, status: e.status, ws: null, remote: false });
        judgeByKey.set(e.keyHash, e.id);
        break;
      }
      case 'panel': panel = { size: e.size, judgeIds: e.judgeIds }; break;
      case 'result': {
        const key = doneKey(e.performance.categoryId, e.performance.slot);
        const c: Current = done.get(key) ?? {
          p: e.performance, phase: 'done', seats: [], judgeAt: new Map(), method: e.method, ready: new Set(), sent: new Map(),
          startedAt: e.startedAt, endedAt: e.endedAt, recorder: e.recorder, result: null, score: null, rev: 0, history: [],
        };
        Object.assign(c, {
          p: e.performance, method: e.method, recorder: e.recorder, startedAt: e.startedAt, endedAt: e.endedAt, rev: e.rev,
          seats: e.seats.map(s => s.seat),
          judgeAt: new Map(e.seats.map(s => [s.seat, s.judgeId])),
          sent: new Map(e.seats.map(s => [s.seat, { sheet: s.sheet, judgeId: s.judgeId, judgeName: s.judgeName, submitId: '', byHost: s.byHost }])),
        });
        score(c);
        c.history.push({ at: e.at, change: e.change, final: c.result!.final });
        if (!done.has(key)) scored++;
        done.set(key, c);
        break;
      }
      case 'void': done.delete(doneKey(e.categoryId, e.slot)); break;
    }
  }
  return scored;
}

/** Leaves the record as it is and starts a new one: new categories, judges and QR code. */
function newTournament() {
  for (const j of judges.values()) try { j.ws?.close(); } catch { /* gone */ }
  judges.clear();
  judgeByKey.clear();
  categories.length = 0;
  done.clear();
  current = null;
  showing = { kind: 'performance' };
  panel = { size: panel.size, judgeIds: Array(panel.size).fill(null) };
  settings = { ...settings, name: '', live: '' };   // the way of scoring carries over; the name and the stream do not
  SESSION = newSession();
  addressCache = null;
  store.startNew();
  store.append({ t: 'tournament', session: SESSION });
  store.append({ t: 'settings', settings });
  console.log(`new tournament: ${store.name}, session ${SESSION}`);
}

/** The data for the CSV: categories in order, their scored performances in performing order. */
function exportData() {
  return categories.map(category => {
    const slots = slotsFor(category);
    const byId = new Map(category.athletes.map(a => [a.id, a]));
    return {
      category,
      rows: rankingOf(category),
      done: slots.flatMap((sl, i) => {
        const d = done.get(doneKey(category.id, sl.key));
        if (!d || !d.score) return [];
        return [{
          order: i + 1,
          d: {
            index: sl.index, poomsae: d.p.poomsae, athlete: byId.get(sl.athleteId)?.name ?? d.p.athlete,
            affiliation: byId.get(sl.athleteId)?.affiliation ?? d.p.affiliation,
            seats: savedSeats(d), score: d.score, revisions: d.history.length, scoredAt: d.history[0]?.at ?? '',
          },
        }];
      }),
    };
  });
}

// ---------- http ----------

const app = express();
app.get('/api/health', (_req, res) => res.json({ ok: true, protocol: PROTOCOL_VERSION, app: APP_VERSION }));

// The judges' page is for any phone on the router; the host and results pages and the record only for
// this PC. This check runs before the static files, which would otherwise hand out host/index.html as is.
// The online link arrives from cloudflared on this PC, so it looks local: it is told apart by
// Cloudflare's headers, and only the judges' page may be reached through it.
const REMOTE_OK = /^\/(judge(\/.*)?|assets\/.*|api\/health|favicon\.ico)$/;
app.use((req, res, next) => {
  if (viaTunnel(req.headers)) {
    if (REMOTE_OK.test(req.path)) next(); else res.status(404).end();
    return;
  }
  const hostOnly = req.path === '/' || req.path === '/index.html' || /^\/(host|display|export)(\/|$)/.test(req.path);
  if (hostOnly && !isLoopback(req.socket.remoteAddress)) { res.status(404).end(); return; }
  next();
});

app.get('/export/:kind.csv', (req, res) => {
  const kind = req.params.kind;
  if (kind !== 'results' && kind !== 'ranking' && kind !== 'practice') { res.status(404).end(); return; }
  const lang: CsvLang = req.query.lang === 'ja' ? 'ja' : 'en';
  if (kind === 'practice') {
    const body = practiceCsv(lang, items.map((it, i) => ({
      n: i + 1, athlete: it.athlete, poomsae: it.poomsae, official: it.official, sent: [...it.sent.values()],
    })));
    const base = practiceStore.name.replace(/\.jsonl$/, '');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.csv"`);
    res.send(body);
    return;
  }
  const data = exportData();
  const body = kind === 'results' ? resultsCsv(lang, data) : rankingCsv(lang, data);
  const base = `${settings.name || 'poomsae'}-${kind}`.replace(/[\\/:*?"<>|]/g, '_');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${kind}.csv"; filename*=UTF-8''${encodeURIComponent(base)}.csv`);
  res.send(body);
});

if (existsSync(WEB_DIST)) {
  app.get('/', (_req, res) => res.redirect('/host/'));
  app.use(express.static(WEB_DIST));
  app.get(['/judge', '/judge/*'], (_req, res) => res.sendFile(join(WEB_DIST, 'judge', 'index.html')));
  app.get(['/host', '/host/*', '/display', '/display/*'], (req, res, next) => {
    res.sendFile(join(WEB_DIST, req.path.startsWith('/display') ? 'display' : 'host', 'index.html'), err => err && next(err));
  });
} else {
  app.get('/', (_req, res) => res.type('text').send('Web app not built yet. Run "npm run build".'));
}

// ---------- websocket ----------

const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  let role: 'host' | 'display' | 'judge' | null = null;
  let me: Judge | null = null;
  const remote = viaTunnel(req.headers);
  const local = isLoopback(req.socket.remoteAddress) && !remote;

  ws.on('message', raw => {
    let msg: ClientMessage;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    // One bad message must not take the event down.
    try { if (handle(msg)) void pushAll(); } catch (err) { console.error('message failed:', err); }
  });

  const fail = (code: ErrorCode) => { send(ws, { type: 'error', code }); return false; };

  /** Returns true when the state changed and every screen should be told. */
  function handle(msg: ClientMessage): boolean {
    if (msg.type === 'ping') { send(ws, { type: 'pong' }); return false; }

    if (msg.type === 'hello') {
      if (msg.protocol !== PROTOCOL_VERSION) { fail('protocol'); ws.close(); return false; }
      if (msg.role !== 'judge') {
        if (!local) { fail('localOnly'); ws.close(); return false; }
        role = msg.role;
        (role === 'host' ? hosts : displays).add(ws);
        return true;
      }
      if (msg.session !== SESSION) { fail('session'); return false; }
      const key = clean(msg.key, 64), name = clean(msg.name, 40);
      if (key.length < 16) return fail('session');
      const keyHash = hashKey(key);
      const known = judgeByKey.get(keyHash);
      let j = known ? judges.get(known) : undefined;
      if (!j) {
        if (!name) return fail('name');
        j = { id: newId(), keyHash, name, affiliation: clean(msg.affiliation, 40), status: 'pending', ws: null, remote };
        judges.set(j.id, j);
        judgeByKey.set(keyHash, j.id);
        saveJudge(j);
        console.log(`judge waiting for approval: ${j.name}${j.affiliation ? ` (${j.affiliation})` : ''}`);
      } else if (j.status === 'pending' && name && (name !== j.name || clean(msg.affiliation, 40) !== j.affiliation)) {
        j.name = name; j.affiliation = clean(msg.affiliation, 40);
        saveJudge(j);
      }
      // The same phone on a new connection: the old one is finished.
      if (j.ws && j.ws !== ws) { const old = j.ws; j.ws = null; try { old.close(); } catch { /* gone */ } }
      j.ws = ws; j.remote = remote; me = j; role = 'judge';
      return true;
    }

    if (role === 'judge' && me) return judgeMessage(me, msg);
    if (role === 'host') return hostMessage(msg);
    return false;
  }

  function judgeMessage(j: Judge, msg: ClientMessage): boolean {
    if (j.status !== 'approved') return false;
    if (msg.type === 'practiceSubmit') {
      send(ws, { type: 'ack', id: String(msg.id) });
      const it = currentItem();
      if (mode !== 'practice' || !it || it.id !== msg.itemId || it.official) return fail('notOpen');
      const had = it.sent.get(j.id);
      if (had) return had.submitId === msg.id ? false : fail('alreadySent');
      const sheet = sheetFrom(msg.sheet);
      if (!sheet) return fail('badSheet');
      // Sent after the host closed it: kept, and marked, since the official score may already have shown.
      const s = { judgeName: j.name, sheet, late: it.closed, submitId: String(msg.id), at: new Date().toISOString() };
      it.sent.set(j.id, s);
      practiceStore.append({ t: 'psheet', itemId: it.id, judgeId: j.id, judgeName: j.name, sheet, late: s.late });
      console.log(`  practice ${items.length}: ${j.name} sent${s.late ? ' (after closing)' : ''}`);
      return true;
    }
    const seat = current ? [...current.judgeAt].find(([, id]) => id === j.id)?.[0] : undefined;
    switch (msg.type) {
      case 'ready': {
        if (!current || !seat || msg.performanceId !== current.p.id || current.phase !== 'ready') return false;
        current.ready.add(seat);
        return true;
      }
      case 'submit': {
        // Always acknowledge, so the phone stops resending; the error says what went wrong.
        send(ws, { type: 'ack', id: String(msg.id) });
        if (!current || !seat || msg.performanceId !== current.p.id) return fail('notOpen');
        const had = current.sent.get(seat);
        if (had) return had.submitId === msg.id ? false : fail('alreadySent');
        if (current.phase !== 'scoring') return fail('notOpen');
        if (!isValidSheet(msg.sheet)) return fail('badSheet');
        const sheet: Sheet = { accuracy: msg.sheet.accuracy, presentation: [...msg.sheet.presentation] as Sheet['presentation'] };
        current.sent.set(seat, { sheet, judgeId: j.id, judgeName: j.name, submitId: String(msg.id), byHost: false });
        console.log(`  ${seat} ${j.name}: sent (${current.sent.size}/${current.seats.length})`);
        if (current.sent.size === current.seats.length) finish(current);
        return true;
      }
    }
    return false;
  }

  function hostMessage(msg: ClientMessage): boolean {
    switch (msg.type) {
      case 'approve': {
        const j = judges.get(msg.judgeId);
        if (!j) return false;
        j.status = msg.ok ? 'approved' : 'rejected';
        saveJudge(j);
        if (!msg.ok && panel.judgeIds.includes(j.id)) {
          panel.judgeIds = panel.judgeIds.map(id => (id === j.id ? null : id));
          store.append({ t: 'panel', ...panel });
        }
        console.log(`judge ${msg.ok ? 'approved' : 'turned away'}: ${j.name}`);
        return true;
      }
      case 'setPanel': {
        // The panel is fixed while an athlete is called or performing.
        if (current && current.phase !== 'done') return false;
        if (!PANEL_SIZES.includes(msg.size)) return false;
        const ids = Array.from({ length: msg.size }, (_, i) => {
          const id = msg.judgeIds?.[i] ?? null;
          return id && judges.get(id)?.status === 'approved' ? id : null;
        });
        // One judge, one seat.
        panel = { size: msg.size, judgeIds: ids.map((id, i) => (id && ids.indexOf(id) === i ? id : null)) };
        store.append({ t: 'panel', ...panel });
        return true;
      }

      case 'settings': {
        settings = settingsFrom(msg.settings);
        store.append({ t: 'settings', settings });
        return true;
      }
      case 'saveCategory': {
        const input = categoryFrom(msg.category);
        if (!input) return false;
        if (msg.id === null) {
          const c: Category = { id: newId(), ...input, reruns: [] };
          categories.push(c);
          saveCategory(c);
          console.log(`category added: ${input.name} (${input.athletes.length} athletes, ${input.poomsae.join(' / ')})`);
          return true;
        }
        const c = categories.find(x => x.id === msg.id);
        // Once a performance is called, the athletes and poomsae must stay as they were.
        if (!c || started(c)) return false;
        // Read in from Court Flow: the athletes and their order are Court Flow's (cfReload takes them again).
        if (c.cf) input.athletes = c.athletes;
        else c.videos = carryVideos(c, input.athletes);
        Object.assign(c, input, { reruns: [] });
        saveCategory(c);
        return true;
      }
      case 'renameCategory': {
        const c = categories.find(x => x.id === msg.id);
        const name = clean(msg.name, 60);
        if (!c || !name) return false;
        c.name = name;
        saveCategory(c);
        return true;
      }
      case 'deleteCategory': {
        const i = categories.findIndex(x => x.id === msg.id);
        if (i < 0 || (current && current.p.categoryId === msg.id && current.phase !== 'done')) return false;
        if (current?.p.categoryId === msg.id) current = null;
        for (const k of [...done.keys()]) if (k.startsWith(`${msg.id}/`)) done.delete(k);
        if (showing.kind === 'ranking' && showing.categoryId === msg.id) showing = { kind: 'performance' };
        console.log(`category deleted: ${categories[i].name}`);
        categories.splice(i, 1);
        store.append({ t: 'categoryDeleted', id: msg.id });
        return true;
      }
      case 'draw': {
        const c = categories.find(x => x.id === msg.categoryId);
        if (!c || started(c) || c.cf) return false;      // Court Flow's categories keep its draw
        c.athletes = drawOrder(c.athletes, n => randomInt(n));
        saveCategory(c);
        console.log(`draw for ${c.name}: ${c.athletes.map(a => a.name).join(', ')}`);
        return true;
      }
      case 'addRerun': {
        const c = categories.find(x => x.id === msg.categoryId);
        const poomsae = clean(msg.poomsae, 40);
        if (!c || !poomsae || !Array.isArray(msg.athleteIds)) return false;
        const ids = [...new Set(msg.athleteIds.map(String))];
        const already = new Set(c.reruns.flatMap(r => r.athleteIds));
        if (ids.length < 2 || ids.some(id => !c.athletes.some(a => a.id === id) || already.has(id))) return false;
        c.reruns.push({ poomsae, athleteIds: ids });
        saveCategory(c);
        console.log(`re-performance in ${c.name}: ${poomsae}`);
        return true;
      }
      case 'deleteRerun': {
        const c = categories.find(x => x.id === msg.categoryId);
        const r = c?.reruns[msg.index];
        if (!c || !r) return false;
        const used = r.athleteIds.some(id =>
          done.has(doneKey(c.id, `${id}:r`)) || (current?.p.categoryId === c.id && current.p.slot === `${id}:r`));
        if (used) return false;
        c.reruns.splice(msg.index, 1);
        saveCategory(c);
        return true;
      }

      case 'setVideos': {
        const c = categories.find(x => x.id === msg.categoryId);
        if (!c || !msg.videos || typeof msg.videos !== 'object') return false;
        const keys = new Set(slotsFor(c).map(s => s.key));
        const videos = { ...(c.videos ?? {}) };
        for (const [k, v] of Object.entries(msg.videos)) {
          if (!keys.has(k)) continue;
          const link = clean(v, 300);
          if (link && videoOf(link)) videos[k] = link; else delete videos[k];
        }
        c.videos = videos;
        saveCategory(c);
        // An athlete already called but not yet started gets the new video too.
        if (current && current.p.categoryId === c.id && current.phase === 'ready') current.p.video = videoOf(videos[current.p.slot]);
        return true;
      }
      case 'cfLink': {
        const text = clean(msg.link, 400);
        if (!text) { courtFlow.unlink(); return true; }
        const link = parseStaffLink(text);
        if (!link) return fail('cfLink');
        courtFlow.link(link.base, link.key, link.court ?? (Math.floor(Number(msg.court)) || 0));
        return true;
      }
      case 'cfWhere': {
        courtFlow.where(Number(msg.court), clean(msg.dayId, 40));
        return true;
      }
      case 'cfImport': {
        const x = courtFlow.cf && cfCategory(courtFlow.cf, String(msg.catId));
        if (!x || !x.athletes.length || categories.some(c => c.cf?.catId === x.catId)) return false;
        const input = categoryFrom({ name: x.name, poomsae: msg.poomsae, order: msg.order, athletes: [] });
        if (!input) return false;
        const athletes = x.athletes.map(a => ({ id: newId(4), name: a.name, affiliation: a.affiliation }));
        const c: Category = {
          id: newId(), ...input, athletes, reruns: [],
          cf: { catId: x.catId, entries: Object.fromEntries(athletes.map((a, i) => [a.id, x.athletes[i].entryId])), sig: cfSig(x.athletes) },
        };
        categories.push(c);
        saveCategory(c);
        console.log(`category read in from Court Flow: ${c.name} (${athletes.length} athletes, ${c.poomsae.join(' / ')})`);
        return true;
      }
      case 'cfReload': {
        const c = categories.find(x => x.id === msg.categoryId);
        const x = c?.cf && courtFlow.cf && cfCategory(courtFlow.cf, c.cf.catId);
        if (!c || !x || started(c)) return false;
        const athletes = x.athletes.map(a => ({ id: newId(4), name: a.name, affiliation: a.affiliation }));
        c.videos = carryVideos(c, athletes);
        c.athletes = athletes;
        c.reruns = [];
        c.cf = { catId: x.catId, entries: Object.fromEntries(athletes.map((a, i) => [a.id, x.athletes[i].entryId])), sig: cfSig(x.athletes) };
        saveCategory(c);
        console.log(`category read again from Court Flow: ${c.name} (${athletes.length} athletes)`);
        return true;
      }
      case 'setOnline': {
        setOnline(!!msg.on);
        console.log(`online ${online ? 'on' : 'off'}`);
        return true;
      }

      case 'call': {
        if (current && current.phase !== 'done') return false;
        const c = categories.find(x => x.id === msg.categoryId);
        const slot = c && slotsFor(c).find(s => s.key === msg.slot);
        if (!c || !slot || done.has(doneKey(c.id, slot.key))) return false;
        if (panel.judgeIds.some(id => !id || judges.get(id)?.status !== 'approved')) return false;
        const athlete = c.athletes.find(a => a.id === slot.athleteId)!;
        const seats = seatsFor(panel.size);
        current = {
          p: {
            id: newId(), categoryId: c.id, category: c.name, slot: slot.key, index: slot.index, poomsaeCount: c.poomsae.length,
            athlete: athlete.name, affiliation: athlete.affiliation, poomsae: slot.poomsae,
            video: videoOf(c.videos?.[slot.key]),
          },
          phase: 'ready',
          seats,
          judgeAt: new Map(seats.map((s, i) => [s, panel.judgeIds[i]!])),
          method: methodFor(seats.length, settings.threeJudge),
          ready: new Set(),
          sent: new Map(),
          startedAt: null,
          endedAt: null,
          recorder: { time: false, boundary: 0 },
          result: null,
          score: null,
          rev: 0,
          history: [],
        };
        showing = { kind: 'performance' };
        console.log(`called ${athlete.name} (${c.name}, ${slot.poomsae}), panel of ${seats.length}`);
        return true;
      }
      case 'start': {
        if (!current || current.phase !== 'ready' || current.ready.size !== current.seats.length) return false;
        current.phase = 'scoring';
        current.startedAt = Date.now();
        console.log(`Shi-jak ${current.p.athlete}`);
        return true;
      }
      case 'baro': {
        if (!current || current.phase !== 'scoring' || current.endedAt !== null) return false;
        stopTimer(current);
        console.log(`Ba-ro ${current.p.athlete}: ${((current.endedAt! - current.startedAt!) / 1000).toFixed(1)} s`);
        return true;
      }
      case 'recorder': {
        if (!current || current.phase === 'ready') return false;
        current.recorder = recorderFrom(msg.recorder);
        if (current.phase === 'done') { score(current); saveResult(current, 'corrected'); }
        console.log(`  recorder ${current.p.athlete}: -${showPoints(recorderTotal(current.recorder))}`);
        return true;
      }
      case 'cancel': {
        if (!current || current.phase === 'done') return false;
        console.log(`cancelled ${current.p.athlete}`);
        current = null;
        return true;
      }
      case 'next': {
        if (!current || current.phase !== 'done') return false;
        current = null;
        return true;
      }
      case 'show': {
        const sh = msg.showing;
        showing = sh?.kind === 'ranking' && categories.some(c => c.id === sh.categoryId)
          ? { kind: 'ranking', categoryId: sh.categoryId } : { kind: 'performance' };
        return true;
      }

      case 'enterScore': {
        // A judge whose phone has failed scores on paper; the host types it in for that seat.
        if (!current || current.phase !== 'scoring' || !current.seats.includes(msg.seat) || current.sent.has(msg.seat)) return false;
        const sheet = sheetFrom(msg.sheet);
        if (!sheet) return fail('badSheet');
        const judgeId = current.judgeAt.get(msg.seat)!;
        current.sent.set(msg.seat, { sheet, judgeId, judgeName: judges.get(judgeId)?.name ?? '?', submitId: '', byHost: true });
        console.log(`  ${msg.seat}: typed in by the host (${current.sent.size}/${current.seats.length})`);
        if (current.sent.size === current.seats.length) finish(current);
        return true;
      }
      case 'correct': {
        const d = done.get(doneKey(msg.categoryId, msg.slot));
        if (!d || !Array.isArray(msg.sheets)) return false;
        const sheets = new Map<Seat, Sheet>();
        for (const x of msg.sheets) {
          const sheet = sheetFrom(x?.sheet);
          if (!sheet || !d.seats.includes(x.seat)) return fail('badSheet');
          sheets.set(x.seat, sheet);
        }
        for (const [seat, sheet] of sheets) {
          const was = d.sent.get(seat)!;
          // A changed score counts as the host's from now on; the judge's own stays in the history.
          if (JSON.stringify(was.sheet) !== JSON.stringify(sheet)) d.sent.set(seat, { ...was, sheet, byHost: true });
        }
        d.recorder = recorderFrom(msg.recorder);
        score(d);
        saveResult(d, 'corrected');
        console.log(`  corrected ${d.p.athlete} (${d.p.poomsae}): ${showPoints(d.result!.final)}`);
        return true;
      }
      case 'void': {
        const key = doneKey(msg.categoryId, msg.slot);
        const d = done.get(key);
        if (!d) return false;
        done.delete(key);
        if (current === d) current = null;
        store.append({ t: 'void', categoryId: msg.categoryId, slot: msg.slot });
        console.log(`  withdrawn: ${d.p.athlete} (${d.p.poomsae}); to be performed again`);
        return true;
      }
      case 'setMode': {
        if (msg.mode !== 'tournament' && msg.mode !== 'practice') return false;
        // Not while an athlete of the tournament is called or performing.
        if (msg.mode === 'practice' && current && current.phase !== 'done') return false;
        mode = msg.mode;
        console.log(`mode: ${mode}`);
        return true;
      }
      case 'practiceOpen': {
        if (mode !== 'practice') return false;
        const last = currentItem();
        if (last) closeItem(last);
        const it: PracticeItem = { id: newId(), athlete: clean(msg.athlete, 60), poomsae: clean(msg.poomsae, 40), closed: false, official: null, sent: new Map() };
        items.push(it);
        practiceDisplay = { ...practiceDisplay, showing: 'item' };
        practiceStore.append({ t: 'item', id: it.id, athlete: it.athlete, poomsae: it.poomsae });
        console.log(`practice ${items.length}: open${it.athlete ? ` (${it.athlete})` : ''}`);
        return true;
      }
      case 'practiceClose': {
        const it = currentItem();
        if (mode !== 'practice' || !it || it.closed) return false;
        closeItem(it);
        console.log(`practice ${items.length}: closed, ${it.sent.size} sent`);
        return true;
      }
      case 'practiceOfficial': {
        // Also to correct one typed in wrong, on any earlier performance.
        const it = items.find(x => x.id === msg.itemId);
        if (!it) return false;
        const accuracy = parseOfficial(String(msg.accuracy ?? ''), OFFICIAL_ACCURACY_MAX);
        const presentation = parseOfficial(String(msg.presentation ?? ''), OFFICIAL_PRESENTATION_MAX);
        if (!accuracy || !presentation) return fail('badOfficial');
        closeItem(it);
        it.official = { accuracy, presentation };
        practiceStore.append({ t: 'official', itemId: it.id, accuracy, presentation });
        console.log(`practice ${items.indexOf(it) + 1}: official ${showPoints(accuracy)} / ${showPoints(presentation)}`);
        return true;
      }
      case 'practiceNew': {
        items.length = 0;
        practiceDisplay = { ...practiceDisplay, showing: 'item' };
        practiceStore.startNew();
        console.log(`new practice: ${practiceStore.name}`);
        return true;
      }
      case 'practiceDisplay': {
        const d = msg.display ?? {};
        practiceDisplay = {
          on: typeof d.on === 'boolean' ? d.on : practiceDisplay.on,
          anonymous: typeof d.anonymous === 'boolean' ? d.anonymous : practiceDisplay.anonymous,
          showing: d.showing === 'item' || d.showing === 'summary' ? d.showing : practiceDisplay.showing,
        };
        return true;
      }

      case 'newTournament': {
        if (current && current.phase !== 'done') return false;
        newTournament();
        return true;
      }
    }
    return false;
  }

  ws.on('close', () => {
    hosts.delete(ws);
    displays.delete(ws);
    if (me && me.ws === ws) { me.ws = null; void pushAll(); }
  });
});

// A second launch would otherwise crash with a raw stack trace. Say what to do instead.
function onServerError(err: NodeJS.ErrnoException) {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT} is already in use. Another Poomsae Scoring server is probably still running.`);
  } else console.error(err);
  const fatal = (globalThis as { __psFatal?: (e: Error) => void }).__psFatal;
  if (fatal) fatal(err); else process.exit(1);
}
server.on('error', onServerError);
wss.on('error', onServerError);

async function start() {
  const lines = store.read();
  if (lines.length) {
    const scored = replay(lines);
    console.log(`resumed ${store.name}: ${categories.length} categories, ${scored} performances scored`);
  } else {
    store.append({ t: 'tournament', session: SESSION });
    store.append({ t: 'settings', settings });
    console.log(`new tournament: ${store.name}`);
  }
  console.log(`  record: ${store.dir}`);
  const practiceLines = practiceStore.read();
  if (practiceLines.length) {
    replayPractice(practiceLines);
    console.log(`  practice: ${practiceStore.name}, ${items.length} performances`);
  }
  PRIMARY_IP = await detectPrimaryIPv4();
  server.listen(PORT, '0.0.0.0', () => {
    const list = lanCandidates(PRIMARY_IP);
    console.log(`Poomsae Scoring server  session ${SESSION}`);
    console.log(`  host:    http://localhost:${PORT}/host/`);
    console.log(`  display: http://localhost:${PORT}/display/`);
    for (const c of list) {
      console.log(`  judges:  http://${c.address}:${PORT}/judge/?s=${SESSION}   [${c.label}]${c.primary ? '  <- phones should use this one' : ''}`);
    }
    if (list.length === 0) console.log('  judges:  no reachable address. Connect this PC to the router.');
  });
}
start();

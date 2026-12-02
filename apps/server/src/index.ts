// The host PC's server. Serves the judges' scoring page over the venue's router, keeps the judges,
// the panel, the categories and the performance in hand, adds up the scores once the whole panel has
// sent, and ranks each category.
//
// Kept in memory for now. The record on disk (corrections, resuming after a restart, CSV) comes later.
import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { detectPrimaryIPv4, isLoopback, lanCandidates } from './net.ts';
import {
  PROTOCOL_VERSION, DEFAULT_SETTINGS, PANEL_SIZES,
  droppedIndices, drawOrder, isValidSheet, methodFor, presentationOf, rankCategory, recorderTotal, scorePerformance, seatsFor,
  showPoints, slotsFor,
  type Category, type CategoryInput, type CategoryView, type ClientMessage, type DisplayView, type ErrorCode, type HostView,
  type JoinAddress, type JudgeInfo, type JudgeStatus, type JudgeView, type PanelMethod, type PanelSize, type Performance,
  type PerformanceScore, type Phase, type RecorderDeductions, type ResultView, type Seat, type ServerMessage, type Settings,
  type Sheet, type Showing,
} from '@poomsae-scoring/shared';

const PORT = Number(process.env.PORT || 8788);
// Bundled into the desktop app there is no import.meta; everything it needs comes from the environment.
const HERE = import.meta.url ? dirname(fileURLToPath(import.meta.url)) : process.cwd();
const ROOT = join(HERE, '..', '..', '..');
const WEB_DIST = process.env.PS_WEB_DIST || join(ROOT, 'apps', 'web', 'dist');
const APP_VERSION = process.env.PS_APP_VERSION || readVersion() || 'dev';
function readVersion(): string | null {
  try { return JSON.parse(readFileSync(join(ROOT, 'apps', 'desktop', 'package.json'), 'utf8')).version ?? null; } catch { return null; }
}

// A 4-digit code in the judges' link, so a page left open from another event cannot join this one.
const SESSION = String(Math.floor(1000 + Math.random() * 9000));
let PRIMARY_IP: string | null = null;

// ---------- state ----------

interface Judge {
  id: string;
  key: string;                                 // the phone's own secret, so a forwarded link cannot score
  name: string;
  affiliation: string;
  status: JudgeStatus;
  ws: WebSocket | null;
}
const judges = new Map<string, Judge>();
const judgeByKey = new Map<string, string>();

let panel: { size: PanelSize; judgeIds: (string | null)[] } = { size: 5, judgeIds: Array(5).fill(null) };

let settings: Settings = { ...DEFAULT_SETTINGS };
const categories: Category[] = [];

interface Sent { sheet: Sheet; judgeId: string; submitId: string; byHost: boolean }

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
}
let current: Current | null = null;

/** Scored performances, by category and slot ("categoryId/slot"). */
const done = new Map<string, Current>();
const doneKey = (categoryId: string, slot: string) => `${categoryId}/${slot}`;

let showing: Showing = { kind: 'performance' };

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
  ({ id: j.id, name: j.name, affiliation: j.affiliation, status: j.status, connected: !!j.ws });

const started = (c: Category) =>
  current?.p.categoryId === c.id || [...done.keys()].some(k => k.startsWith(`${c.id}/`));

function scoresOf(c: Category): Map<string, PerformanceScore> {
  const m = new Map<string, PerformanceScore>();
  for (const [k, d] of done) if (k.startsWith(`${c.id}/`) && d.score) m.set(d.p.slot, d.score);
  return m;
}

const rankingOf = (c: Category) => rankCategory(c, scoresOf(c), settings.combine);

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
      };
    }),
    ranking: rankingOf(c),
  };
}

const timingOf = (c: Current) => ({ startedAt: c.startedAt, endedAt: c.endedAt, limit: settings.timeLimit });

async function hostView(): Promise<HostView> {
  return {
    appVersion: APP_VERSION,
    session: SESSION,
    addresses: await joinAddresses(),
    judges: [...judges.values()].map(judgeInfo),
    panel: { size: panel.size, seats: seatsFor(panel.size).map((seat, i) => ({ seat, judgeId: panel.judgeIds[i] ?? null })) },
    settings,
    categories: categories.map(categoryView),
    performance: current && {
      ...current.p,
      phase: current.phase,
      seats: current.seats,
      readySeats: current.seats.filter(s => current!.ready.has(s)),
      sentSeats: current.seats.filter(s => current!.sent.has(s)),
      timing: timingOf(current),
      recorder: current.recorder,
      result: current.result,
    },
    showing,
  };
}

function judgeView(j: Judge): JudgeView {
  const seatNow = current ? [...current.judgeAt].find(([, id]) => id === j.id)?.[0] ?? null : null;
  const panelSeat = seatsFor(panel.size)[panel.judgeIds.indexOf(j.id)] ?? null;
  const sent = seatNow && current ? current.sent.get(seatNow) : undefined;
  return {
    me: { id: j.id, name: j.name, affiliation: j.affiliation, status: j.status },
    seat: seatNow ?? panelSeat,
    performance: current && seatNow ? { ...current.p, phase: current.phase } : null,
    ready: !!(current && seatNow && current.ready.has(seatNow)),
    sent: sent ? sent.sheet : null,
  };
}

function displayView(): DisplayView {
  const sh = showing;
  const cat = sh.kind === 'ranking' ? categories.find(c => c.id === sh.categoryId) : undefined;
  if (cat) {
    return { tournament: settings.name, performance: null, result: null, ranking: { category: cat.name, poomsae: cat.poomsae, rows: rankingOf(cat) } };
  }
  return {
    tournament: settings.name,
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
        judgeName: judges.get(s.judgeId)?.name ?? '?',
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

function finish(c: Current) {
  stopTimer(c);
  score(c);
  c.phase = 'done';
  done.set(doneKey(c.p.categoryId, c.p.slot), c);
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
  return next;
}

// ---------- http ----------

const app = express();
app.get('/api/health', (_req, res) => res.json({ ok: true, protocol: PROTOCOL_VERSION, app: APP_VERSION }));

if (existsSync(WEB_DIST)) {
  // The judges' page is for any phone on the router; the host and results pages only for this PC.
  // This check runs before the static files, which would otherwise hand out host/index.html as is.
  app.use((req, res, next) => {
    const hostOnly = req.path === '/' || req.path === '/index.html' || /^\/(host|display)(\/|$)/.test(req.path);
    if (hostOnly && !isLoopback(req.socket.remoteAddress)) { res.status(404).end(); return; }
    next();
  });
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
  const local = isLoopback(req.socket.remoteAddress);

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
      const known = judgeByKey.get(key);
      let j = known ? judges.get(known) : undefined;
      if (!j) {
        if (!name) return fail('name');
        j = { id: newId(), key, name, affiliation: clean(msg.affiliation, 40), status: 'pending', ws: null };
        judges.set(j.id, j);
        judgeByKey.set(key, j.id);
        console.log(`judge waiting for approval: ${j.name}${j.affiliation ? ` (${j.affiliation})` : ''}`);
      } else if (j.status === 'pending' && name) {
        j.name = name; j.affiliation = clean(msg.affiliation, 40);
      }
      // The same phone on a new connection: the old one is finished.
      if (j.ws && j.ws !== ws) { const old = j.ws; j.ws = null; try { old.close(); } catch { /* gone */ } }
      j.ws = ws; me = j; role = 'judge';
      return true;
    }

    if (role === 'judge' && me) return judgeMessage(me, msg);
    if (role === 'host') return hostMessage(msg);
    return false;
  }

  function judgeMessage(j: Judge, msg: ClientMessage): boolean {
    if (j.status !== 'approved') return false;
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
        current.sent.set(seat, { sheet, judgeId: j.id, submitId: String(msg.id), byHost: false });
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
        if (!msg.ok) panel.judgeIds = panel.judgeIds.map(id => (id === j.id ? null : id));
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
        return true;
      }

      case 'settings': {
        settings = settingsFrom(msg.settings);
        return true;
      }
      case 'saveCategory': {
        const input = categoryFrom(msg.category);
        if (!input) return false;
        if (msg.id === null) {
          categories.push({ id: newId(), ...input, reruns: [] });
          console.log(`category added: ${input.name} (${input.athletes.length} athletes, ${input.poomsae.join(' / ')})`);
          return true;
        }
        const c = categories.find(x => x.id === msg.id);
        // Once a performance is called, the athletes and poomsae must stay as they were.
        if (!c || started(c)) return false;
        Object.assign(c, input, { reruns: [] });
        return true;
      }
      case 'renameCategory': {
        const c = categories.find(x => x.id === msg.id);
        const name = clean(msg.name, 60);
        if (!c || !name) return false;
        c.name = name;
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
        return true;
      }
      case 'draw': {
        const c = categories.find(x => x.id === msg.categoryId);
        if (!c || started(c)) return false;
        c.athletes = drawOrder(c.athletes, n => randomInt(n));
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
        const r = msg.recorder;
        current.recorder = { time: !!r?.time, boundary: Math.min(20, Math.max(0, Math.floor(Number(r?.boundary) || 0))) };
        if (current.phase === 'done') score(current);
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

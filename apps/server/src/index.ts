// The host PC's server. Serves the judges' scoring page over the venue's router, keeps the judges,
// the panel and the performance in hand, and adds up the scores once the whole panel has sent.
//
// Kept in memory for now. The record on disk (corrections, resuming after a restart, CSV) comes later.
import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { detectPrimaryIPv4, isLoopback, lanCandidates } from './net.ts';
import {
  PROTOCOL_VERSION, droppedIndices, isValidSheet, methodFor, presentationOf, scorePerformance, seatsFor, showPoints,
  PANEL_SIZES,
  type ClientMessage, type DisplayView, type ErrorCode, type HostView, type JoinAddress, type JudgeInfo, type JudgeStatus,
  type JudgeView, type PanelSize, type Performance, type Phase, type ResultView, type Seat, type ServerMessage, type Sheet,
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

interface Sent { sheet: Sheet; judgeId: string; submitId: string; byHost: boolean }
interface Current {
  p: Performance;
  phase: Phase;
  seats: Seat[];
  judgeAt: Map<Seat, string>;                  // the panel as it stood when the athlete was announced
  ready: Set<Seat>;
  sent: Map<Seat, Sent>;
  result: ResultView | null;
}
let current: Current | null = null;
const history: { performance: Performance; result: ResultView }[] = [];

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

async function hostView(): Promise<HostView> {
  return {
    appVersion: APP_VERSION,
    session: SESSION,
    addresses: await joinAddresses(),
    judges: [...judges.values()].map(judgeInfo),
    panel: { size: panel.size, seats: seatsFor(panel.size).map((seat, i) => ({ seat, judgeId: panel.judgeIds[i] ?? null })) },
    performance: current && {
      ...current.p,
      phase: current.phase,
      seats: current.seats,
      readySeats: current.seats.filter(s => current!.ready.has(s)),
      sentSeats: current.seats.filter(s => current!.sent.has(s)),
      result: current.result,
    },
    history,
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
  return {
    performance: current && { ...current.p, phase: current.phase, seats: current.seats, sentCount: current.sent.size },
    result: current?.result ?? null,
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

function finish(c: Current) {
  const method = methodFor(c.seats.length);
  const sheets = c.seats.map(s => c.sent.get(s)!.sheet);
  const score = scorePerformance(sheets, method);
  const dropA = droppedIndices(sheets.map(s => s.accuracy), method);
  const dropP = droppedIndices(sheets.map(presentationOf), method);
  const mark = (d: { low: number; high: number } | null, i: number) => (!d ? null : d.high === i ? 'high' : d.low === i ? 'low' : null);
  c.result = {
    method,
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
    accuracy: score.accuracy,
    presentation: score.presentation,
    deduction: score.deduction,
    final: score.final,
  };
  c.phase = 'done';
  console.log(`  result ${c.p.athlete} (${c.p.poomsae}): ${showPoints(score.final)}`
    + `  accuracy ${showPoints(score.accuracy)}  presentation ${showPoints(score.presentation)}`);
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
        // The panel is fixed while an athlete is announced or performing.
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
      case 'prepare': {
        if (current && current.phase !== 'done') return false;
        if (current?.result) history.push({ performance: current.p, result: current.result });
        const athlete = clean(msg.athlete), poomsae = clean(msg.poomsae);
        if (!athlete || !poomsae) return false;
        const seats = seatsFor(panel.size);
        if (panel.judgeIds.some(id => !id || judges.get(id)?.status !== 'approved')) return false;
        current = {
          p: { id: newId(), athlete, affiliation: clean(msg.affiliation), poomsae },
          phase: 'ready',
          seats,
          judgeAt: new Map(seats.map((s, i) => [s, panel.judgeIds[i]!])),
          ready: new Set(),
          sent: new Map(),
          result: null,
        };
        console.log(`announced ${athlete} (${poomsae}), panel of ${seats.length}`);
        return true;
      }
      case 'start': {
        if (!current || current.phase !== 'ready' || current.ready.size !== current.seats.length) return false;
        current.phase = 'scoring';
        console.log(`start ${current.p.athlete}`);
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
        history.push({ performance: current.p, result: current.result! });
        current = null;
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

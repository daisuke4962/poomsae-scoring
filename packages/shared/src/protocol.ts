// What the host PC, the judges' phones and the results display say to each other over the WebSocket.
//
// The server sends each kind of screen its own complete view on every change, rather than a stream of
// small updates: a phone that reconnects is simply shown where things stand. Views carry only what
// that screen may see. A judge never sees another judge's score, and nobody sees any score of a
// performance until the whole panel has sent theirs (WT handbook: judges must not be swayed).
import type { Frac, PanelMethod, Sheet, Tenths } from './score.ts';

/** Raised whenever a message changes shape. A page from an older build is told to reload. */
export const PROTOCOL_VERSION = 1;

/** Panel sizes: a referee plus 2, 4 or 6 judges. The referee scores too. */
export type PanelSize = 3 | 5 | 7;
export const PANEL_SIZES: PanelSize[] = [3, 5, 7];

/** A seat on the panel: R for the referee, J1 to J6 for the judges. Scores are kept by seat. */
export type Seat = string;
export function seatsFor(size: PanelSize): Seat[] {
  return ['R', ...Array.from({ length: size - 1 }, (_, i) => `J${i + 1}`)];
}

/** The recognized poomsae a host can pick from. Free text is allowed too, for anything else. */
export const RECOGNIZED_POOMSAE = [
  'Taegeuk 1 Jang', 'Taegeuk 2 Jang', 'Taegeuk 3 Jang', 'Taegeuk 4 Jang',
  'Taegeuk 5 Jang', 'Taegeuk 6 Jang', 'Taegeuk 7 Jang', 'Taegeuk 8 Jang',
  'Koryo', 'Keumgang', 'Taebaek', 'Pyongwon', 'Sipjin', 'Jitae', 'Chonkwon', 'Hansu', 'Ilyeo',
] as const;

// ---- what each screen is shown ------------------------------------------------------------------

export type JudgeStatus = 'pending' | 'approved' | 'rejected';

export interface JudgeInfo {
  id: string;
  name: string;
  affiliation: string;
  status: JudgeStatus;
  connected: boolean;
}

/**
 * Where a performance stands.
 * ready:   the athlete is announced, the panel is asked to confirm it is ready
 * scoring: under way; judges score and send
 * done:    every seat has sent; the result is shown
 */
export type Phase = 'ready' | 'scoring' | 'done';

export interface SeatScore {
  seat: Seat;
  judgeName: string;
  accuracy: Tenths;
  presentation: Tenths;                        // the three items added up
  items: [Tenths, Tenths, Tenths];
  /** Whether this seat's accuracy or presentation was the one dropped as highest or lowest. */
  droppedAccuracy: 'high' | 'low' | null;
  droppedPresentation: 'high' | 'low' | null;
  /** True when the host typed this score in from paper. */
  byHost: boolean;
}

export interface ResultView {
  method: PanelMethod;
  seats: SeatScore[];
  accuracy: Frac;
  presentation: Frac;
  deduction: Tenths;
  final: Frac;
}

export interface Performance {
  id: string;
  athlete: string;
  affiliation: string;
  poomsae: string;
}

export interface PerformanceView extends Performance {
  phase: Phase;
  seats: Seat[];
  readySeats: Seat[];
  sentSeats: Seat[];
  result: ResultView | null;                   // only once phase is done
}

export interface PanelView {
  size: PanelSize;
  seats: { seat: Seat; judgeId: string | null }[];
}

export interface JoinAddress { address: string; label: string; primary: boolean; url: string; qr: string }

export interface HostView {
  appVersion: string;
  session: string;
  addresses: JoinAddress[];
  judges: JudgeInfo[];
  panel: PanelView;
  performance: PerformanceView | null;
  history: { performance: Performance; result: ResultView }[];
}

export interface JudgeView {
  me: { id: string; name: string; affiliation: string; status: JudgeStatus };
  seat: Seat | null;
  performance: (Performance & { phase: Phase }) | null;   // only when this judge sits on the panel
  ready: boolean;
  sent: Sheet | null;                                       // what the server holds from this judge
}

export interface DisplayView {
  performance: (Performance & { phase: Phase; seats: Seat[]; sentCount: number }) | null;
  result: ResultView | null;
}

// ---- messages -------------------------------------------------------------------------------------

export type ClientMessage =
  | { type: 'hello'; role: 'judge'; protocol: number; session: string; key: string; name: string; affiliation: string }
  | { type: 'hello'; role: 'host' | 'display'; protocol: number }
  | { type: 'ping' }
  // judge
  | { type: 'ready'; performanceId: string }
  | { type: 'submit'; id: string; performanceId: string; sheet: Sheet }
  // host
  | { type: 'approve'; judgeId: string; ok: boolean }
  | { type: 'setPanel'; size: PanelSize; judgeIds: (string | null)[] }
  | { type: 'prepare'; athlete: string; affiliation: string; poomsae: string }
  | { type: 'start' }
  | { type: 'cancel' }
  | { type: 'next' };

export type ErrorCode =
  | 'protocol'        // the page is older or newer than the server
  | 'session'         // the QR code is from another session
  | 'localOnly'       // the host and display pages open only on the host PC
  | 'name'            // a judge must give a name
  | 'badSheet'        // a score outside the rules
  | 'notOpen'         // the performance is not open for that
  | 'alreadySent';    // a different score was already sent for this seat

export type ServerMessage =
  | { type: 'pong' }
  | { type: 'ack'; id: string }
  | { type: 'error'; code: ErrorCode }
  | { type: 'host'; view: HostView }
  | { type: 'judge'; view: JudgeView }
  | { type: 'display'; view: DisplayView };

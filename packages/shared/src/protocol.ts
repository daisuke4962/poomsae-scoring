// What the host PC, the judges' phones and the results display say to each other over the WebSocket.
//
// The server sends each kind of screen its own complete view on every change, rather than a stream of
// small updates: a phone that reconnects is simply shown where things stand. Views carry only what
// that screen may see. A judge never sees another judge's score, and nobody sees any score of a
// performance until the whole panel has sent theirs (WT handbook: judges must not be swayed).
import type { Frac, PanelMethod, RecorderDeductions, Sheet, Tenths } from './score.ts';
import type { Category, OrderMode, Playback, RankRow, Settings, Slot } from './event.ts';
import type { Video } from './youtube.ts';
import type { Diff, JudgeSummary, Official } from './practice.ts';

/** Raised whenever a message changes shape. A page from an older build is told to reload. */
export const PROTOCOL_VERSION = 8;

/** Panel sizes: a referee plus 2, 4 or 6 judges. The referee scores too. */
export type PanelSize = 3 | 5 | 7;
export const PANEL_SIZES: PanelSize[] = [3, 5, 7];

/** A seat on the panel: R for the referee, J1 to J6 for the judges. Scores are kept by seat. */
export type Seat = string;
export function seatsFor(size: PanelSize): Seat[] {
  return ['R', ...Array.from({ length: size - 1 }, (_, i) => `J${i + 1}`)];
}

/** The recognized poomsae offered in the lists. Any other name can be typed in. */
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
  remote: boolean;                             // joined through the online link rather than the venue's router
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

/** One performance as every screen names it. */
export interface Performance {
  id: string;
  categoryId: string;
  category: string;                            // the category's name
  slot: string;                                // which of the category's performances (see event.ts)
  index: number | null;                        // which of the category's poomsae; null for a re-performance
  poomsaeCount: number;
  athlete: string;
  affiliation: string;
  poomsae: string;
  video: Video | null;                         // online: the YouTube video of this performance
}

/** The recorder's work: the timer from Shi-jak to Ba-ro, and the deductions taken off the final score. */
export interface Timing {
  startedAt: number | null;                    // ms since epoch on the host PC (all its screens share the clock)
  endedAt: number | null;
  limit: number;                               // seconds
}

export interface PerformanceView extends Performance {
  phase: Phase;
  seats: Seat[];
  readySeats: Seat[];
  sentSeats: Seat[];
  timing: Timing;
  recorder: RecorderDeductions;
  result: ResultView | null;                   // only once phase is done
}

export interface PanelView {
  size: PanelSize;
  seats: { seat: Seat; judgeId: string | null }[];
}

export interface JoinAddress { address: string; label: string; primary: boolean; url: string; qr: string }

/** The online link: a Cloudflare quick tunnel to this PC, and the judges' link and QR code through it. */
export interface TunnelInfo {
  state: 'off' | 'starting' | 'up' | 'error';
  url: string | null;
  qr: string | null;
  error: string | null;                        // 'missing' | 'spawn' | 'exited' | 'timeout'
}

export type SlotState = 'waiting' | 'current' | 'done';
/** One seat's sheet as kept: who scored it, and whether the host typed it in from paper. */
export interface SeatSheet { seat: Seat; judgeName: string; sheet: Sheet; byHost: boolean }

/** A scored performance as kept, for corrections: every seat's sheet, the recorder, and the history. */
export interface SlotDetail {
  seats: SeatSheet[];
  recorder: RecorderDeductions;
  revisions: { at: string; change: 'scored' | 'corrected'; final: Frac }[];
}

export interface SlotView extends Slot {
  athlete: string;
  affiliation: string;
  state: SlotState;
  final: Frac | null;
  detail: SlotDetail | null;                   // once scored
}

export interface CategoryView extends Category {
  /** The athletes, poomsae and order can change only until the first performance is scored. */
  started: boolean;
  slots: SlotView[];
  ranking: RankRow[];
  /** Read in from Court Flow, and the athletes or their order there have changed since. */
  cfChanged: boolean;
}

/**
 * The link to Court Flow (the HQ app) and what it has for this court.
 * off:         not linked
 * connecting:  linked, nothing read yet
 * ok:          read in the last few seconds
 * unreachable: no answer (Court Flow closed, another network, a wrong address)
 * forbidden:   Court Flow refused the key (it was made new there): paste the new link
 * old:         that Court Flow is too old to take the scores
 */
/** forbidden: Court Flow no longer knows this PC (its link was issued again or removed). taken: the link was
 *  already registered by another device. notCourt: the link is not a court's (waiting area, reception, awards). */
export type CourtFlowStatus = 'off' | 'connecting' | 'ok' | 'unreachable' | 'forbidden' | 'taken' | 'notCourt' | 'old';

export interface CourtFlowItem {
  catId: string;
  name: string;
  count: number;
  drawn: boolean;
  locked: boolean;
  /** The category here read in from it, if any. */
  categoryId: string | null;
}

export interface CourtFlowView {
  link: { base: string; court: number; dayId: string } | null;
  status: CourtFlowStatus;
  version: string;                             // Court Flow's version, once read
  file: string;                                // Court Flow's tournament record
  /** Court Flow takes results only at HQ (its setting): scores cannot be sent from here. */
  hqOnly: boolean;
  days: { id: string; label: string }[];
  courts: number;
  list: CourtFlowItem[];
  /** Scores not yet in Court Flow (null: not known, as Court Flow has not been read since this app started), and why the last one was refused, if it was. */
  pending: number | null;
  refused: string | null;
}

/** What the results screen shows: the performance under way, or a category's ranking. */
export type Showing = { kind: 'performance' } | { kind: 'ranking'; categoryId: string };

/** What the host is running: the tournament, or practice (scoring along with an official stream). */
export type Mode = 'tournament' | 'practice';

/**
 * One performance scored in practice.
 * open:   being scored
 * closed: the host closed it before the official score showed; a score sent now is marked late
 * An official score can be entered once closed (entering it closes it too); after that nothing more is taken.
 */
export type PracticeState = 'open' | 'closed';

export interface PracticeRow { judgeId: string; judgeName: string; sheet: Sheet; late: boolean; diff: Diff | null }

export interface PracticeItemView {
  id: string;
  n: number;                                   // 1, 2, 3 … in this practice
  athlete: string;
  poomsae: string;
  state: PracticeState;
  official: Official | null;
  sentIds: string[];                           // who has sent
  rows: PracticeRow[];                         // everyone's scores, once closed
}

/**
 * Practice on the results screen, for everyone in the room to learn from. Off unless the host turns it on.
 * anonymous: people show as A, B, C … instead of their names
 * showing:   the performance being scored, or everyone's leaning so far
 */
export interface PracticeDisplay { on: boolean; anonymous: boolean; showing: 'item' | 'summary' }

export interface PracticeView {
  display: PracticeDisplay;
  record: string;                              // the file this practice is written to
  items: PracticeItemView[];                   // oldest first; the last is the one being scored
  summary: JudgeSummary[];
  spreads: { itemId: string; count: number; spread: Frac }[];   // furthest from the panel first
}

export interface HostView {
  mode: Mode;
  practice: PracticeView;
  appVersion: string;
  session: string;
  addresses: JoinAddress[];
  online: boolean;
  tunnel: TunnelInfo;
  judges: JudgeInfo[];
  panel: PanelView;
  settings: Settings;
  categories: CategoryView[];
  performance: PerformanceView | null;
  showing: Showing;
  record: string;                              // the file this tournament is written to
  courtFlow: CourtFlowView;
}

export interface JudgeView {
  me: { id: string; name: string; affiliation: string; status: JudgeStatus };
  seat: Seat | null;
  performance: (Performance & { phase: Phase; playback: Playback; startedAt: number | null }) | null;   // only when this judge sits on the panel
  /** The event's live stream, for approved judges. */
  live: Video | null;
  /** The host PC's clock when this view was sent, so a phone can tell how far into the video Shi-jak was. */
  serverNow: number;
  /** In practice: the performance being scored, what this person sent, and how it compares. */
  practice: {
    item: { id: string; n: number; athlete: string; poomsae: string; state: PracticeState } | null;
    sent: Sheet | null;
    late: boolean;
    official: Official | null;
    diff: Diff | null;
    summary: JudgeSummary | null;
  } | null;
  ready: boolean;
  sent: Sheet | null;                                       // what the server holds from this judge
}

/** Practice as the results screen shows it. Scores appear only once the official score is in. */
export interface PracticeDisplayView {
  showing: 'item' | 'summary';
  item: {
    n: number; athlete: string; poomsae: string; state: PracticeState;
    sentCount: number; total: number;
    official: Official | null;
    rows: { name: string; sheet: Sheet; late: boolean; diff: Diff }[];          // closest to the panel first
    mean: { accuracy: Frac; presentation: Frac; diff: Diff } | null;           // of everyone who sent
  } | null;
  summary: { name: string; count: number; accuracy: Frac; presentation: Frac; spread: Frac }[];
}

export interface DisplayView {
  tournament: string;
  practice: PracticeDisplayView | null;        // in practice, when the host shows it
  performance: (Performance & { phase: Phase; seats: Seat[]; sentCount: number; timing: Timing }) | null;
  result: ResultView | null;
  ranking: { category: string; poomsae: string[]; rows: RankRow[] } | null;
}

// ---- messages -------------------------------------------------------------------------------------

export interface CategoryInput {
  name: string;
  poomsae: string[];
  order: OrderMode;
  athletes: { name: string; affiliation: string }[];
}

export type ClientMessage =
  | { type: 'hello'; role: 'judge'; protocol: number; session: string; key: string; name: string; affiliation: string }
  | { type: 'hello'; role: 'host' | 'display'; protocol: number }
  | { type: 'ping' }
  // judge
  | { type: 'ready'; performanceId: string }
  | { type: 'submit'; id: string; performanceId: string; sheet: Sheet }
  | { type: 'practiceSubmit'; id: string; itemId: string; sheet: Sheet }
  // host: judges and panel
  | { type: 'approve'; judgeId: string; ok: boolean }
  | { type: 'setPanel'; size: PanelSize; judgeIds: (string | null)[] }
  // host: the tournament
  | { type: 'settings'; settings: Partial<Settings> }
  | { type: 'saveCategory'; id: string | null; category: CategoryInput }
  | { type: 'renameCategory'; id: string; name: string }
  | { type: 'deleteCategory'; id: string }
  | { type: 'draw'; categoryId: string }
  | { type: 'addRerun'; categoryId: string; athleteIds: string[]; poomsae: string }
  | { type: 'deleteRerun'; categoryId: string; index: number }
  | { type: 'setVideos'; categoryId: string; videos: Record<string, string> }   // slot key -> YouTube link ('' removes)
  | { type: 'setOnline'; on: boolean }
  // host: Court Flow
  | { type: 'cfLink'; link: string }           // the staff link from Court Flow; '' unlinks
  | { type: 'cfWhere'; dayId: string }                         // the day shown; the court is Court Flow's
  | { type: 'cfImport'; catId: string; poomsae: string[]; order: OrderMode }
  | { type: 'cfReload'; categoryId: string }                  // take the athletes and order again, before it starts
  // host: running a performance
  | { type: 'call'; categoryId: string; slot: string }
  | { type: 'start' }
  | { type: 'baro' }
  | { type: 'recorder'; recorder: RecorderDeductions }
  | { type: 'cancel' }
  | { type: 'next' }
  | { type: 'show'; showing: Showing }
  // host: the record
  | { type: 'enterScore'; seat: Seat; sheet: Sheet }       // a seat's score typed in from paper, while scoring
  | { type: 'correct'; categoryId: string; slot: string; sheets: { seat: Seat; sheet: Sheet }[]; recorder: RecorderDeductions }
  | { type: 'void'; categoryId: string; slot: string }      // withdraw a score; the athlete performs again
  | { type: 'newTournament' }
  // host: practice
  | { type: 'setMode'; mode: Mode }
  | { type: 'practiceOpen'; athlete: string; poomsae: string }
  | { type: 'practiceClose' }
  | { type: 'practiceOfficial'; itemId: string; accuracy: string; presentation: string }   // as typed
  | { type: 'practiceNew' }
  | { type: 'practiceDisplay'; display: Partial<PracticeDisplay> };

export type ErrorCode =
  | 'protocol'        // the page is older or newer than the server
  | 'session'         // the QR code is from another session
  | 'localOnly'       // the host and display pages open only on the host PC
  | 'name'            // a judge must give a name
  | 'badSheet'        // a score outside the rules
  | 'notOpen'         // the performance is not open for that
  | 'alreadySent'     // a different score was already sent for this seat
  | 'badOfficial'     // an official score that is not a number in range
  | 'cfLink'          // not a Court Flow staff link
  | 'cfOldLink';      // a staff link from a Court Flow too old for this app

export type ServerMessage =
  | { type: 'pong' }
  | { type: 'ack'; id: string }
  | { type: 'error'; code: ErrorCode }
  | { type: 'host'; view: HostView }
  | { type: 'judge'; view: JudgeView }
  | { type: 'display'; view: DisplayView };

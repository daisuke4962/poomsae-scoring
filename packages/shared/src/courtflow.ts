// Working with Court Flow, the tournament's HQ app, over the venue's network.
//
// Poomsae Scoring reads a court's poomsae categories (ranked by score) from Court Flow with its staff
// link, with the athletes in Court Flow's performing order, and sends each athlete's score back once
// all their poomsae are scored. Court Flow ranks on the score alone, so where two scores show the same,
// this app's place (WT tie-breaks, a re-performance) goes with them as `tb`. Pure functions here; the
// server does the reading and sending.
import { showPoints } from './score.ts';
import type { Category, RankRow } from './event.ts';

// ---- what is read from Court Flow (only the parts used here) --------------------------------------

export interface CfScore { score: number; at: number; tb?: number }

export interface CfState {
  settings: { resultEntry: 'court' | 'hq' | 'both' };
  days: { id: string; date: string; courts: number }[];
  plans: Record<string, { courts: string[][] }>;
  categories: { id: string; name: string; event: 'K' | 'P'; format: string; dayId: string }[];
  entries: { id: string; event: 'K' | 'P'; type: 'single' | 'pair' | 'team'; athleteIds: string[]; label: string; withdrawn: boolean }[];
  athletes: { id: string; name: string; club: string }[];
  draws: Record<string, { slots: (string | null)[]; locked: boolean }>;
  assigned: Record<string, string>;
  scores: Record<string, Record<string, CfScore>>;
}

/** Who Court Flow takes this device to be: a court's (from 0), or another post's. */
export type CfRole = { kind: 'court'; court: number } | { kind: 'reception' | 'waiting' | 'awards' };

/** Court Flow's answer to POST /api/staff/pair and GET /api/staff/state. */
export interface CfReply { app: string; file: string; state: CfState; now: number; role?: CfRole }

/** The oldest Court Flow that takes the tie place with a score and registers each device. */
export const CF_MIN_VERSION = '0.5.0';

/** Whether a Court Flow version is new enough. A build from source ('dev') is taken as new. */
export function cfVersionOk(v: string): boolean {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v);
  if (!m) return true;
  const [a, b, c] = CF_MIN_VERSION.split('.').map(Number);
  const x = [+m[1], +m[2], +m[3]];
  return x[0] !== a ? x[0] > a : x[1] !== b ? x[1] > b : x[2] >= c;
}

/**
 * A staff link from Court Flow's "Devices and screens" (http://192.168.1.10:8790/staff/#<invitation>):
 * where it is, and the invitation. Each invitation is for one device: the first to use it is registered,
 * and Court Flow decides which court it is. Null if it is not such a link.
 */
export function parseStaffLink(text: string): { base: string; invite: string } | null {
  let u: URL;
  try { u = new URL(text.trim()); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!/^\/staff\/?$/.test(u.pathname)) return null;
  const invite = u.hash.slice(1);
  return /^[\w-]{32}$/.test(invite) ? { base: u.origin, invite } : null;
}

/** A staff link of the older kind (…/staff/?k=…), from a Court Flow too old for this app. */
export const oldStaffLink = (text: string) => /\/staff\/?\?(.*&)?k=/.test(text.trim());

/** Today's day if Court Flow has one with today's date, else its first. */
export function cfToday(cf: CfState, today: string): string {
  return cf.days.find(d => d.date === today)?.id ?? cf.days[0]?.id ?? '';
}

/** A day's label: its date, or "Day n". */
export const cfDayLabel = (cf: CfState, id: string) => {
  const i = cf.days.findIndex(d => d.id === id);
  return cf.days[i]?.date || `Day ${i + 1}`;
};

/** One performer as Court Flow has them: a single athlete, or a pair or team under its name. */
export interface CfAthlete { entryId: string; name: string; affiliation: string }

export interface CfCategory {
  catId: string;
  name: string;
  /** In performing order once drawn. */
  athletes: CfAthlete[];
  drawn: boolean;
  /** Court Flow takes scores only once the draw is locked. */
  locked: boolean;
}

function performer(cf: CfState, entryId: string): CfAthlete | null {
  const e = cf.entries.find(x => x.id === entryId);
  if (!e) return null;
  const people = e.athleteIds.map(id => cf.athletes.find(a => a.id === id)).filter((a): a is CfState['athletes'][number] => !!a);
  const name = e.type === 'single' ? people[0]?.name ?? '' : e.label || people.map(a => a.name).join('・');
  const clubs = [...new Set(people.map(a => a.club.trim()).filter(Boolean))];
  return { entryId, name: name.slice(0, 60), affiliation: clubs.join('・').slice(0, 60) };
}

/** A category's performers: in the draw's order, without anyone withdrawn. */
export function cfCategory(cf: CfState, catId: string): CfCategory | null {
  const c = cf.categories.find(x => x.id === catId);
  if (!c || c.event !== 'P' || c.format !== 'score') return null;
  const d = cf.draws[catId];
  const out = new Set(cf.entries.filter(e => e.withdrawn).map(e => e.id));
  const ids = d
    ? d.slots.filter((id): id is string => !!id && cf.assigned[id] === catId)
    : Object.keys(cf.assigned).filter(id => cf.assigned[id] === catId);
  const athletes = ids.filter(id => !out.has(id)).map(id => performer(cf, id)).filter((a): a is CfAthlete => !!a && !!a.name);
  return { catId, name: c.name, athletes, drawn: !!d, locked: !!d?.locked };
}

/**
 * The poomsae categories ranked by score on a court that day, in Court Flow's order. Before the day
 * is planned, every such category of the day (the court is not known yet).
 */
export function cfCourtList(cf: CfState, dayId: string, court: number): CfCategory[] {
  const first = cf.days[0]?.id ?? '';
  const ofDay = (c: CfState['categories'][number]) => (c.dayId || first) === dayId;
  const plan = cf.plans[dayId];
  const ids = plan ? plan.courts[court] ?? [] : cf.categories.filter(ofDay).map(c => c.id);
  return ids.map(id => cfCategory(cf, id)).filter((c): c is CfCategory => !!c);
}

/** Courts on a day (at least one). */
export const cfCourts = (cf: CfState, dayId: string) =>
  Math.max(1, cf.days.find(d => d.id === dayId)?.courts ?? 1, cf.plans[dayId]?.courts.length ?? 0);

/** Compares what was read in with what Court Flow has now: the same people, names and order. */
export const cfSig = (athletes: readonly CfAthlete[]) =>
  athletes.map(a => [a.entryId, a.name, a.affiliation].join('\u0001')).join('\u0002');

// ---- the link kept on a category --------------------------------------------------------------------

/** A category read in from Court Flow: which one, and each athlete's entry there. */
export interface CfLink {
  catId: string;
  /** Athlete id here -> entry id in Court Flow. */
  entries: Record<string, string>;
  /** cfSig of the performers when read in. */
  sig: string;
}

/** The score as Court Flow takes it: three decimals, rounded half up as shown here. */
export const cfPoints = (row: RankRow) => (row.final ? Number(showPoints(row.final)) : null);

export interface CfSend { entryId: string; score: number; tb?: number }

/**
 * What Court Flow should hold for a linked category: every athlete with all poomsae scored. A score
 * that shows the same as another's carries this app's place as the tie place.
 */
export function cfWanted(c: Category, ranking: readonly RankRow[]): CfSend[] {
  if (!c.cf) return [];
  const rows = ranking.filter(r => r.place !== null && r.final && c.cf!.entries[r.athleteId]);
  const pts = new Map(rows.map(r => [r.athleteId, cfPoints(r)!]));
  return rows.map(r => {
    const score = pts.get(r.athleteId)!;
    const level = rows.some(o => o !== r && pts.get(o.athleteId) === score);
    return { entryId: c.cf!.entries[r.athleteId], score, ...(level ? { tb: r.place! } : {}) };
  });
}

/**
 * The scores still to send: those Court Flow lacks or holds differently. A score Court Flow has that
 * this app has not (typed in at HQ, or one withdrawn here before the athlete performs again) is left alone.
 */
export function cfToSend(wanted: readonly CfSend[], have: Record<string, CfScore> | undefined): CfSend[] {
  return wanted.filter(w => {
    const h = have?.[w.entryId];
    return !h || h.score !== w.score || h.tb !== w.tb;
  });
}

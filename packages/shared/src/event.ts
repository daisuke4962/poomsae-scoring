// A tournament day: categories, their athletes in performing order, and each category's ranking.
//
// The default format is the one most domestic open events use (and the All Japan championships):
// every athlete performs the category's poomsae (usually two), and the category is ranked on the
// combined score. Cut-offs and brackets come later. Pure functions, so they can be tested on their own.
import {
  rank, scoreRound, type Combine, type DecidedBy, type Frac, type PanelMethod, type PerformanceScore, type RoundScore,
} from './score.ts';
import type { CfLink } from './courtflow.ts';

export interface Settings {
  name: string;                                // the tournament's name, shown on the host screen
  threeJudge: PanelMethod;                     // how a three-judge panel is averaged
  combine: Combine;                            // how a category's poomsae are put together
  timeLimit: number;                           // seconds from Shi-jak to Ba-ro; beyond it the recorder takes 0.3
  playback: Playback;                          // online: who starts each performance's video
  /**
   * A YouTube live stream of the whole event ('' for none). While set, every approved judge watches it
   * at the top of their phone, in the tournament and in practice, and the performances' own videos are not used.
   */
  live: string;
}

/**
 * Online, when a performance has a video:
 * host: Shi-jak starts it on every judge's phone at once, and nobody can pause or rewind it
 * self: each judge presses play on their own phone once Shi-jak opens the scoring
 */
export type Playback = 'host' | 'self';

export const DEFAULT_SETTINGS: Settings = { name: '', threeJudge: 'mean', combine: 'average', timeLimit: 90, playback: 'host', live: '' };

/**
 * byAthlete: each athlete performs all the category's poomsae in a row (A1 A2 B1 B2 ...)
 * byRound:   everyone performs the first poomsae, then everyone the second (A1 B1 ... A2 B2 ...)
 */
export type OrderMode = 'byAthlete' | 'byRound';

export interface Athlete { id: string; name: string; affiliation: string }

/** Athletes level on every count of Art. 18 perform once more; this decides among them only. */
export interface Rerun { poomsae: string; athleteIds: string[] }

export interface Category {
  id: string;
  name: string;
  poomsae: string[];                           // one or two
  order: OrderMode;
  athletes: Athlete[];                         // in performing order
  reruns: Rerun[];
  /** Online: each performance's YouTube link as the host pasted it, by slot key. */
  videos?: Record<string, string>;
  /** Read in from Court Flow: the athletes and their order come from there, and the scores go back. */
  cf?: CfLink;
}

/** One performance to be called: an athlete and one of the category's poomsae, or a re-performance. */
export interface Slot {
  key: string;                                 // unique within the category
  athleteId: string;
  index: number | null;                        // which of the category's poomsae; null for a re-performance
  poomsae: string;
}

export const slotKey = (athleteId: string, index: number | null) => `${athleteId}:${index ?? 'r'}`;

/** Every performance of a category, in the order they are called. */
export function slotsFor(c: Category): Slot[] {
  const out: Slot[] = [];
  const add = (a: Athlete, i: number) => out.push({ key: slotKey(a.id, i), athleteId: a.id, index: i, poomsae: c.poomsae[i] });
  if (c.order === 'byRound') c.poomsae.forEach((_, i) => c.athletes.forEach(a => add(a, i)));
  else c.athletes.forEach(a => c.poomsae.forEach((_, i) => add(a, i)));
  for (const r of c.reruns) {
    for (const id of r.athleteIds) out.push({ key: slotKey(id, null), athleteId: id, index: null, poomsae: r.poomsae });
  }
  return out;
}

/**
 * Athletes typed or pasted in, one per line: the name, then the affiliation, separated by a tab (a
 * pasted spreadsheet), a comma or 「、」. A leading number column (an entry number) is dropped.
 */
export function parseAthletes(text: string): { name: string; affiliation: string }[] {
  const out: { name: string; affiliation: string }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let cells = (line.includes('\t') ? line.split('\t') : line.split(/[,，、]/)).map(s => s.trim()).filter(Boolean);
    if (cells.length >= 2 && /^\d+\.?$/.test(cells[0])) cells = cells.slice(1);
    if (!cells.length) continue;
    out.push({ name: cells[0].slice(0, 60), affiliation: cells.slice(1).join(' ').slice(0, 60) });
  }
  return out;
}

/** A fair shuffle for the draw. `random` returns an integer in [0, n). */
export function drawOrder<T>(items: readonly T[], random: (n: number) => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---- ranking a category ---------------------------------------------------------------------------

/** What separated an athlete from the one above: an Art. 18 count, or the re-performance. */
export type PlaceReason = DecidedBy | 'rerun';

export interface RankRow {
  athleteId: string;
  name: string;
  affiliation: string;
  place: number | null;                        // null until every poomsae of the athlete is scored
  final: Frac | null;
  perPoomsae: (Frac | null)[];                 // each poomsae's final, for the table
  decidedBy: PlaceReason | null;
  /** Level with a neighbour on every count. A re-performance can separate them, if the host wants one. */
  tied: boolean;
  rerunFinal: Frac | null;                     // the re-performance's score, once there is one
}

/**
 * Ranks a category on the combined score with the Art. 18 tie-breaks. Athletes still level after
 * all of them can re-perform: once every one of a level group has a re-performance score, that group
 * is ordered by it alone (Art. 18: the earlier scores are not carried over), with the same tie-breaks.
 * Athletes not finished yet are listed after the ranked ones, in performing order.
 */
export function rankCategory(c: Category, scores: ReadonlyMap<string, PerformanceScore>, combine: Combine): RankRow[] {
  const perf = (a: Athlete, i: number | null) => scores.get(slotKey(a.id, i)) ?? null;
  const rows = new Map<string, RankRow>();
  const complete: { id: string; score: RoundScore }[] = [];
  for (const a of c.athletes) {
    const per = c.poomsae.map((_, i) => perf(a, i));
    const row: RankRow = {
      athleteId: a.id, name: a.name, affiliation: a.affiliation, place: null, final: null,
      perPoomsae: per.map(p => p?.final ?? null), decidedBy: null, tied: false, rerunFinal: perf(a, null)?.final ?? null,
    };
    rows.set(a.id, row);
    if (per.length && per.every(p => p)) {
      const score = scoreRound(per as PerformanceScore[], combine);
      row.final = score.final;
      complete.push({ id: a.id, score });
    }
  }

  const placings = rank(complete);
  for (const p of placings) Object.assign(rows.get(p.id)!, { place: p.place, decidedBy: p.decidedBy, tied: p.rerun });

  // Level groups that have all re-performed are put in order by the re-performance alone.
  for (let i = 0; i < placings.length;) {
    let j = i;
    while (j + 1 < placings.length && placings[j + 1].place === placings[i].place) j++;
    const group = placings.slice(i, j + 1);
    const reruns = group.map(g => {
      const s = perf(c.athletes.find(a => a.id === g.id)!, null);
      return s && { id: g.id, score: scoreRound([s]) };
    });
    if (group.length > 1 && reruns.every(Boolean)) {
      const base = placings[i].place;
      for (const r of rank(reruns as { id: string; score: RoundScore }[])) {
        const row = rows.get(r.id)!;
        row.place = base + r.place - 1;
        // The first keeps what set the group apart from above; the rest were separated by the re-performance.
        row.decidedBy = r.decidedBy === null ? group[0].decidedBy : r.decidedBy === 'tied' ? 'tied' : 'rerun';
        row.tied = r.rerun;
      }
    }
    i = j + 1;
  }

  const ranked = [...rows.values()].filter(r => r.place !== null).sort((a, b) => a.place! - b.place!);
  return [...ranked, ...c.athletes.map(a => rows.get(a.id)!).filter(r => r.place === null)];
}

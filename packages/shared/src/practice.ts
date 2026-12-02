// Practice mode: a few people score the same performance (usually from an official live stream) and
// compare their scores with the official panel's. Any number of people take part; there are no seats.
//
// Only accuracy and presentation are compared: those are what a judge gives. The recorder's
// deductions come off the final score and are not any judge's.
//
// Everything stays exact, as in score.ts: values are fractions of tenths, so an official 2.37 is
// 237/10 tenths and differences and averages never drift. Rounding happens only for display.
import { abs, add, compare, div, frac, presentationOf, showPoints, sub, type Frac, type Sheet, type Tenths } from './score.ts';

/** The official panel's scores for one performance, as the stream shows them. */
export interface Official { accuracy: Frac; presentation: Frac }

/** One person's score minus the official one. Positive: they gave more than the panel. */
export interface Diff { accuracy: Frac; presentation: Frac }

export const OFFICIAL_ACCURACY_MAX: Tenths = 40;
export const OFFICIAL_PRESENTATION_MAX: Tenths = 60;

/**
 * An official score as typed: '2.37', '4,9', '5'. Up to three decimals, from 0 to `max` (in tenths).
 * Returns tenths as a fraction, or null when it is not such a number.
 */
export function parseOfficial(text: string, max: Tenths): Frac | null {
  const m = /^\s*(\d{1,2})(?:[.,](\d{1,3}))?\s*$/.exec(text);
  if (!m) return null;
  const dec = m[2] ?? '';
  const scale = 10 ** dec.length;
  const points = frac(Number(m[1]) * scale + Number(dec || 0), scale);
  const tenths = frac(points.n * 10, points.d);
  return compare(tenths, frac(max)) > 0 ? null : tenths;
}

export function diffOf(sheet: Sheet, official: Official): Diff {
  return {
    accuracy: sub(frac(sheet.accuracy), official.accuracy),
    presentation: sub(frac(presentationOf(sheet)), official.presentation),
  };
}

/** How far off, both parts together: |accuracy| + |presentation|. */
export const spreadOf = (d: Diff): Frac => add(abs(d.accuracy), abs(d.presentation));

/** A difference as text, with its sign: +0.130, -0.050, 0.000. Rounded half away from zero. */
export function showDiff(f: Frac, decimals = 3): string {
  const s = showPoints(abs(f), decimals);
  if (/^0\.?0*$/.test(s)) return s;
  return (f.n < 0 ? '-' : '+') + s;
}

export interface PracticeEntry { judgeId: string; judgeName: string; itemId: string; diff: Diff }

export interface JudgeSummary {
  judgeId: string;
  judgeName: string;
  count: number;                               // performances compared (those with an official score)
  accuracy: Frac;                              // mean difference: below zero, stricter than the panel
  presentation: Frac;
  spread: Frac;                                // mean of how far off, both parts together
  worst: { itemId: string; spread: Frac }[];   // the performances furthest off, up to three
}

const ZERO = frac(0);

/** Each person's average against the panel, closest first. */
export function summarize(entries: readonly PracticeEntry[]): JudgeSummary[] {
  const by = new Map<string, PracticeEntry[]>();
  for (const e of entries) by.set(e.judgeId, [...(by.get(e.judgeId) ?? []), e]);
  const out: JudgeSummary[] = [...by.values()].map(list => {
    const n = list.length;
    const sum = (f: (e: PracticeEntry) => Frac) => list.reduce((a, e) => add(a, f(e)), ZERO);
    const worst = list
      .map(e => ({ itemId: e.itemId, spread: spreadOf(e.diff) }))
      .filter(w => w.spread.n !== 0)
      .sort((a, b) => compare(b.spread, a.spread))
      .slice(0, 3);
    return {
      judgeId: list[0].judgeId,
      judgeName: list[list.length - 1].judgeName,
      count: n,
      accuracy: div(sum(e => e.diff.accuracy), n),
      presentation: div(sum(e => e.diff.presentation), n),
      spread: div(sum(e => spreadOf(e.diff)), n),
      worst,
    };
  });
  return out.sort((a, b) => compare(a.spread, b.spread) || a.judgeName.localeCompare(b.judgeName));
}

/** Each performance's mean distance from the panel over everyone who scored it, furthest first. */
export function itemSpreads(entries: readonly PracticeEntry[]): { itemId: string; count: number; spread: Frac }[] {
  const by = new Map<string, Frac[]>();
  for (const e of entries) by.set(e.itemId, [...(by.get(e.itemId) ?? []), spreadOf(e.diff)]);
  return [...by.entries()]
    .map(([itemId, list]) => ({ itemId, count: list.length, spread: div(list.reduce(add, ZERO), list.length) }))
    .sort((a, b) => compare(b.spread, a.spread));
}

/** Everyone's average score for one performance, and how far that average is from the panel. */
export function meanOf(sheets: readonly Sheet[], official: Official): { accuracy: Frac; presentation: Frac; diff: Diff } | null {
  if (!sheets.length) return null;
  const n = sheets.length;
  const accuracy = div(sheets.reduce((a, s) => add(a, frac(s.accuracy)), ZERO), n);
  const presentation = div(sheets.reduce((a, s) => add(a, frac(presentationOf(s))), ZERO), n);
  return { accuracy, presentation, diff: { accuracy: sub(accuracy, official.accuracy), presentation: sub(presentation, official.presentation) } };
}

/** A stand-in for a name on the shared screen: 0 → A, 25 → Z, 26 → AA. */
export function letterOf(i: number): string {
  let s = '';
  for (let k = i + 1; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + ((k - 1) % 26)) + s;
  return s;
}

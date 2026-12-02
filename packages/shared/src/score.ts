// The arithmetic of recognized poomsae scoring (WT Poomsae Competition Rules, in force 2024-09-30,
// Articles 15 to 18). Pure functions, no I/O, so the server, the screens and the tests share them.
//
// Every score is an integer count of tenths (1 = 0.1 point). Adding 0.1s as decimals drifts
// (0.1 + 0.2 = 0.30000000000000004), and a ranking must never turn on that.
//
// Averages are kept as exact fractions of tenths, not rounded, so two athletes are compared on what
// they actually scored. Rounding happens only when a number is shown (`showPoints`).

/** A score in tenths of a point: 1 = 0.1. */
export type Tenths = number;

/** An exact value in tenths: n / d, with d > 0. */
export interface Frac { n: number; d: number }

export const ACCURACY_MAX: Tenths = 40;        // accuracy starts at 4.0
export const ITEM_MAX: Tenths = 20;            // each presentation item runs 0.0 to 2.0
export const PRESENTATION_ITEMS = 3;           // speed and power, rhythm and tempo, expression of energy

/** What one accuracy press takes off: a minor mistake, a major one, or a restart. */
export type Deduction = 1 | 3 | 6;
export const MINOR: Deduction = 1;
export const MAJOR: Deduction = 3;
export const RESTART: Deduction = 6;

/** One judge's finished score for one performance. */
export interface Sheet {
  accuracy: Tenths;                            // 0 to 40, after deductions
  presentation: [Tenths, Tenths, Tenths];      // 0 to 20 each
}

/** The recorder's deductions for one performance (Art. 16): -0.3 for time, -0.3 for the boundary. */
export interface RecorderDeductions {
  time: boolean;                               // under or over the allowed time
  boundary: number;                            // times the athlete left the boundary
}
export const RECORDER_PENALTY: Tenths = 3;
export const NO_RECORDER_DEDUCTIONS: RecorderDeductions = { time: false, boundary: 0 };

/** Accuracy after a judge's presses: 4.0 less every deduction, never below zero. */
export function accuracyFrom(deductions: readonly Deduction[]): Tenths {
  return Math.max(0, ACCURACY_MAX - deductions.reduce((a, b) => a + b, 0));
}

export function presentationOf(s: Sheet): Tenths {
  return s.presentation[0] + s.presentation[1] + s.presentation[2];
}

/** A sheet a judge could really have sent: whole tenths, inside the ranges. */
export function isValidSheet(s: unknown): s is Sheet {
  if (!s || typeof s !== 'object') return false;
  const { accuracy, presentation } = s as Sheet;
  const tenth = (v: unknown, max: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
  return tenth(accuracy, ACCURACY_MAX)
    && Array.isArray(presentation) && presentation.length === PRESENTATION_ITEMS
    && presentation.every(v => tenth(v, ITEM_MAX));
}

// ---- fractions --------------------------------------------------------------------------------

function gcd(a: number, b: number): number {
  a = Math.abs(a); b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}
export function frac(n: number, d = 1): Frac {
  if (d === 0) throw new Error('zero denominator');
  if (d < 0) { n = -n; d = -d; }
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
export const add = (a: Frac, b: Frac): Frac => frac(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Frac, b: Frac): Frac => frac(a.n * b.d - b.n * a.d, a.d * b.d);
export const div = (a: Frac, k: number): Frac => frac(a.n, a.d * k);
export const abs = (a: Frac): Frac => frac(Math.abs(a.n), a.d);
/** Negative when a < b, zero when equal, positive when a > b. */
export const compare = (a: Frac, b: Frac): number => a.n * b.d - b.n * a.d;

// ---- one performance ----------------------------------------------------------------------------

/**
 * How a panel's scores become one: 'trimmed' drops the single highest and the single lowest and
 * averages the rest (Art. 16.4); 'mean' averages all of them. A five- or seven-judge panel is always
 * trimmed. A three-judge panel is a domestic choice, plain mean by default.
 */
export type PanelMethod = 'trimmed' | 'mean';

export function methodFor(panelSize: number, threeJudge: PanelMethod = 'mean'): PanelMethod {
  return panelSize === 3 ? threeJudge : 'trimmed';
}

/** One part (accuracy or presentation) across the panel. Ties at the top or bottom drop one each. */
export function partAverage(values: readonly Tenths[], method: PanelMethod): Frac {
  if (values.length === 0) throw new Error('no scores');
  if (method === 'mean') return frac(values.reduce((a, b) => a + b, 0), values.length);
  if (values.length < 3) throw new Error('dropping the highest and lowest needs at least 3 scores');
  const sorted = [...values].sort((a, b) => a - b);
  const kept = sorted.slice(1, -1);
  return frac(kept.reduce((a, b) => a + b, 0), kept.length);
}

/**
 * Which scores a trimmed average left out, by position: the first of the lowest and the last of the
 * highest, so two equal scores never both show as dropped. Null for a plain mean.
 */
export function droppedIndices(values: readonly Tenths[], method: PanelMethod): { low: number; high: number } | null {
  if (method === 'mean' || values.length < 3) return null;
  let low = 0, high = values.length - 1;
  values.forEach((v, i) => { if (v < values[low]) low = i; });
  for (let i = values.length - 1; i >= 0; i--) if (values[i] > values[high]) high = i;
  if (high === low) high = low === values.length - 1 ? 0 : values.length - 1;   // every score the same
  return { low, high };
}

export interface PerformanceScore {
  accuracy: Frac;                              // the panel's accuracy
  presentation: Frac;                          // the panel's presentation
  deduction: Tenths;                           // the recorder's total
  final: Frac;                                 // accuracy + presentation - deduction, not below zero
  allJudges: Tenths;                           // every judge's accuracy + presentation, highest and lowest included (Art. 18)
}

export function scorePerformance(sheets: readonly Sheet[], method: PanelMethod,
  recorder: RecorderDeductions = NO_RECORDER_DEDUCTIONS): PerformanceScore {
  const accuracy = partAverage(sheets.map(s => s.accuracy), method);
  const presentation = partAverage(sheets.map(presentationOf), method);
  const deduction = recorderTotal(recorder);
  const raw = sub(add(accuracy, presentation), frac(deduction));
  return {
    accuracy, presentation, deduction,
    final: raw.n < 0 ? frac(0) : raw,
    allJudges: sheets.reduce((t, s) => t + s.accuracy + presentationOf(s), 0),
  };
}

export function recorderTotal(r: RecorderDeductions): Tenths {
  return (r.time ? RECORDER_PENALTY : 0) + Math.max(0, Math.floor(r.boundary)) * RECORDER_PENALTY;
}

// ---- a round of several poomsae ---------------------------------------------------------------

/** Two poomsae in one round are averaged (Art. 7); some events add them instead. */
export type Combine = 'average' | 'sum';

export interface RoundScore {
  final: Frac;
  presentation: Frac;                          // first tie-break: combined the same way as the final
  allJudges: Tenths;                           // second tie-break: every judge's total over the round
}

export function scoreRound(performances: readonly PerformanceScore[], how: Combine = 'average'): RoundScore {
  if (performances.length === 0) throw new Error('no performances');
  const sum = (pick: (p: PerformanceScore) => Frac) => performances.reduce((t, p) => add(t, pick(p)), frac(0));
  const k = how === 'average' ? performances.length : 1;
  return {
    final: div(sum(p => p.final), k),
    presentation: div(sum(p => p.presentation), k),
    allJudges: performances.reduce((t, p) => t + p.allJudges, 0),
  };
}

// ---- ranking ----------------------------------------------------------------------------------

/** What separated an athlete from the one just above (Art. 18), or 'tied' when nothing did. */
export type DecidedBy = 'final' | 'presentation' | 'allJudges' | 'tied';

export interface Placing<Id> {
  id: Id;
  place: number;                               // 1, 2, 2, 4 ... athletes still tied share a place
  decidedBy: DecidedBy | null;                 // null for the first
  rerun: boolean;                              // tied on every count: a re-performance decides it
}

/**
 * Orders a category by the final score, then the two tie-breaks of Art. 18: the higher presentation
 * score, then the higher total of every judge's score. Athletes level on all three share a place and
 * are marked for a re-performance, which the rules settle with a newly drawn poomsae.
 */
export function rank<Id>(entries: readonly { id: Id; score: RoundScore }[]): Placing<Id>[] {
  const cmp = (a: RoundScore, b: RoundScore): [number, DecidedBy] => {
    let c = compare(b.final, a.final);
    if (c) return [c, 'final'];
    c = compare(b.presentation, a.presentation);
    if (c) return [c, 'presentation'];
    c = b.allJudges - a.allJudges;
    if (c) return [c, 'allJudges'];
    return [0, 'tied'];
  };
  const sorted = [...entries].sort((a, b) => cmp(a.score, b.score)[0]);
  const out: Placing<Id>[] = [];
  sorted.forEach((e, i) => {
    if (i === 0) { out.push({ id: e.id, place: 1, decidedBy: null, rerun: false }); return; }
    const [c, by] = cmp(sorted[i - 1].score, e.score);
    const tied = c === 0;
    out.push({ id: e.id, place: tied ? out[i - 1].place : i + 1, decidedBy: by, rerun: tied });
    if (tied) out[i - 1].rerun = true;
  });
  return out;
}

// ---- showing a score ----------------------------------------------------------------------------

/** How a shown score is cut to its decimals. Half up unless decided otherwise. */
export type Rounding = 'half-up' | 'down';

/** Shown scores carry three decimals (decided 2026-12-02), e.g. 7.767. */
export const SHOW_DECIMALS = 3;

/** A score in points as text, e.g. 7.767. Only for display: never compare or rank on this. */
export function showPoints(v: Frac | Tenths, decimals = SHOW_DECIMALS, rounding: Rounding = 'half-up'): string {
  const f = typeof v === 'number' ? frac(v) : v;
  // points = n / (10 d); scaled = points * 10^decimals, as an exact fraction
  const scale = 10 ** decimals;
  const num = f.n * scale, den = f.d * 10;
  let q = Math.floor(num / den);
  if (rounding === 'half-up' && (num - q * den) * 2 >= den) q += 1;
  const s = String(Math.abs(q)).padStart(decimals + 1, '0');
  const sign = q < 0 ? '-' : '';
  return decimals === 0 ? sign + s : `${sign}${s.slice(0, -decimals)}.${s.slice(-decimals)}`;
}

import { showPoints, type Frac, type Performance, type Tenths } from '@poomsae-scoring/shared';
import { fmt, type Dict } from './i18n';

/** One judge's own figure, in the 0.1 steps they pressed: 36 → "3.6". */
export const tenths = (v: Tenths) => (v / 10).toFixed(1);

/** A panel average or final score, three decimals: the only place a score is rounded. */
export const points = (v: Frac | Tenths) => showPoints(v);

/** Which of the category's poomsae this is ("1st of 2"), "re-performance", or nothing for a single poomsae. */
export function partLabel(t: Dict, p: Pick<Performance, 'index' | 'poomsaeCount'>): string {
  if (p.index === null) return t.rerun;
  return p.poomsaeCount > 1 ? fmt(t.nthPoomsae, { n: p.index + 1 }) : '';
}

/** Seconds as m:ss, e.g. 83.4 → "1:23". */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

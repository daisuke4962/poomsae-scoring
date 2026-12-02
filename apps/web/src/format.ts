import { showPoints, type Frac, type Tenths } from '@poomsae-scoring/shared';

/** One judge's own figure, in the 0.1 steps they pressed: 36 → "3.6". */
export const tenths = (v: Tenths) => (v / 10).toFixed(1);

/** A panel average or final score, three decimals: the only place a score is rounded. */
export const points = (v: Frac | Tenths) => showPoints(v);

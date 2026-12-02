// Run with: npm test   (Node strips the types itself; no build step)
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accuracyFrom, isValidSheet, partAverage, droppedIndices, methodFor, scorePerformance, scoreRound, rank, showPoints,
  frac, compare, recorderTotal, MINOR, MAJOR, RESTART, type Sheet, type Tenths,
} from './score.ts';

const sheet = (accuracy: Tenths, a: Tenths, b: Tenths, c: Tenths): Sheet => ({ accuracy, presentation: [a, b, c] });
/** A judge whose presentation items add up to `p`, split as evenly as the 0.1 steps allow. */
const sheetP = (accuracy: Tenths, p: Tenths): Sheet => {
  const a = Math.floor(p / 3), r = p - a * 3;
  return sheet(accuracy, a + (r > 0 ? 1 : 0), a + (r > 1 ? 1 : 0), a);
};

describe('accuracy', () => {
  test('starts at 4.0 and loses 0.1, 0.3 or 0.6 per press', () => {
    assert.equal(accuracyFrom([]), 40);
    assert.equal(accuracyFrom([MINOR, MAJOR, RESTART]), 30);
    assert.equal(accuracyFrom([MINOR, MINOR, MINOR]), 37);
  });
  test('never goes below zero', () => {
    assert.equal(accuracyFrom(Array(20).fill(MAJOR)), 0);
  });
});

describe('a sheet a judge could send', () => {
  test('accepts whole tenths in range', () => {
    assert.ok(isValidSheet(sheet(40, 20, 20, 20)));
    assert.ok(isValidSheet(sheet(0, 0, 0, 0)));
  });
  test('rejects decimals, out-of-range values and the wrong shape', () => {
    assert.ok(!isValidSheet(sheet(39.5, 10, 10, 10)));
    assert.ok(!isValidSheet(sheet(41, 10, 10, 10)));
    assert.ok(!isValidSheet(sheet(30, 21, 10, 10)));
    assert.ok(!isValidSheet(sheet(30, -1, 10, 10)));
    assert.ok(!isValidSheet({ accuracy: 30, presentation: [10, 10] }));
    assert.ok(!isValidSheet(null));
  });
});

describe('the panel', () => {
  test('five judges: the highest and lowest are dropped, the middle three averaged', () => {
    assert.deepEqual(partAverage([32, 30, 35, 31, 28], 'trimmed'), frac(31));
  });
  test('seven judges keep the middle five', () => {
    assert.deepEqual(partAverage([10, 20, 30, 40, 50, 60, 70], 'trimmed'), frac(200, 5));
  });
  test('equal highest scores drop only one of them', () => {
    assert.deepEqual(partAverage([30, 30, 30, 20, 40], 'trimmed'), frac(30));
    assert.deepEqual(partAverage([40, 40, 30, 30, 20], 'trimmed'), frac(100, 3));
  });
  test('three judges take a plain mean by default, or keep the middle one when trimmed', () => {
    assert.equal(methodFor(3), 'mean');
    assert.equal(methodFor(3, 'trimmed'), 'trimmed');
    assert.equal(methodFor(5, 'mean'), 'trimmed');
    assert.deepEqual(partAverage([30, 33, 35], 'mean'), frac(98, 3));
    assert.deepEqual(partAverage([30, 33, 35], 'trimmed'), frac(33));
  });
  test('trimming fewer than three scores is refused', () => {
    assert.throws(() => partAverage([30, 31], 'trimmed'));
  });
});

describe('which scores were dropped', () => {
  test('the lowest and the highest, by position', () => {
    assert.deepEqual(droppedIndices([32, 30, 35, 31, 28], 'trimmed'), { low: 4, high: 2 });
  });
  test('ties drop the first of the lowest and the last of the highest', () => {
    assert.deepEqual(droppedIndices([30, 28, 35, 28, 35], 'trimmed'), { low: 1, high: 4 });
  });
  test('all the same: still two different seats', () => {
    const d = droppedIndices([30, 30, 30], 'trimmed')!;
    assert.notEqual(d.low, d.high);
  });
  test('nothing is dropped from a plain mean', () => {
    assert.equal(droppedIndices([30, 31, 32], 'mean'), null);
  });
});

describe('one performance', () => {
  const panel = [sheetP(32, 45), sheetP(30, 48), sheetP(35, 50), sheetP(31, 44), sheetP(28, 47)];
  test('accuracy and presentation are averaged apart, then added (Art. 16.4)', () => {
    const s = scorePerformance(panel, 'trimmed');
    assert.deepEqual(s.accuracy, frac(31));                  // 30 31 32
    assert.deepEqual(s.presentation, frac(140, 3));          // 45 47 48
    assert.deepEqual(s.final, frac(233, 3));                 // 7.766...
    assert.equal(showPoints(s.final), '7.767');
    assert.equal(s.allJudges, 156 + 234);
  });
  test("the recorder's deductions come off the final score", () => {
    const s = scorePerformance(panel, 'trimmed', { time: true, boundary: 1 });
    assert.equal(s.deduction, 6);
    assert.deepEqual(s.final, frac(233 - 18, 3));
    assert.equal(recorderTotal({ time: false, boundary: 2 }), 6);
  });
  test('the final score never goes below zero', () => {
    const low = Array(5).fill(sheet(0, 0, 0, 1));
    assert.deepEqual(scorePerformance(low, 'trimmed', { time: true, boundary: 2 }).final, frac(0));
  });
  test('tenths add exactly where decimals would drift', () => {
    assert.notEqual(0.1 + 0.2, 0.3);
    const s = scorePerformance([sheet(1, 2, 0, 0), sheet(1, 2, 0, 0), sheet(1, 2, 0, 0)], 'mean');
    assert.deepEqual(s.final, frac(3));
    assert.equal(showPoints(s.final), '0.300');
  });
});

describe('a round of two poomsae', () => {
  const p = (final: number, presentation: number, allJudges: number) =>
    ({ accuracy: frac(0), presentation: frac(presentation), deduction: 0, final: frac(final), allJudges });
  test('averages the two (Art. 7) by default, or adds them', () => {
    const r = scoreRound([p(75, 45, 380), p(70, 44, 360)]);
    assert.deepEqual(r.final, frac(145, 2));
    assert.deepEqual(r.presentation, frac(89, 2));
    assert.equal(r.allJudges, 740);
    assert.deepEqual(scoreRound([p(75, 45, 380), p(70, 44, 360)], 'sum').final, frac(145));
  });
});

describe('ranking and ties (Art. 18)', () => {
  const r = (final: number, presentation: number, allJudges: number) =>
    ({ final: frac(final), presentation: frac(presentation), allJudges });
  const entries = [
    { id: 'A', score: r(75, 45, 400) },
    { id: 'B', score: r(75, 46, 400) },
    { id: 'C', score: r(75, 46, 410) },
    { id: 'D', score: r(75, 46, 410) },
    { id: 'E', score: r(80, 40, 300) },
  ];
  const out = rank(entries);
  const by = Object.fromEntries(out.map(x => [x.id, x]));
  test('the higher final score wins', () => {
    assert.equal(out[0].id, 'E');
    assert.equal(by.E.place, 1);
  });
  test('level finals go to the higher presentation score, then the higher all-judges total', () => {
    assert.equal(by.B.place, 4);
    assert.equal(by.B.decidedBy, 'allJudges');      // B sits below C and D on the all-judges total
    assert.equal(by.A.place, 5);
    assert.equal(by.A.decidedBy, 'presentation');
  });
  test('level on everything: same place, and a re-performance is needed', () => {
    assert.equal(by.C.place, 2);
    assert.equal(by.D.place, 2);
    assert.ok(by.C.rerun && by.D.rerun);
    assert.ok(!by.B.rerun && !by.E.rerun);
  });
  test('exact fractions decide, not the rounded figures', () => {
    // 7.76666... and 7.7665 both show as 7.767 but are not the same score
    const close = rank([
      { id: 'y', score: { final: frac(15533, 200), presentation: frac(40), allJudges: 1 } },
      { id: 'x', score: { final: frac(233, 3), presentation: frac(40), allJudges: 1 } },
    ]);
    assert.equal(close[0].id, 'x');
    assert.equal(close[1].place, 2);
    assert.equal(showPoints(frac(233, 3)), '7.767');
    assert.equal(showPoints(frac(15533, 200)), '7.767');
    assert.ok(compare(frac(233, 3), frac(15533, 200)) > 0);
  });
});

describe('showing a score', () => {
  test('three decimals by default, rounded half up or cut down', () => {
    assert.equal(showPoints(40), '4.000');
    assert.equal(showPoints(frac(233, 3)), '7.767');
    assert.equal(showPoints(frac(233, 3), 3, 'down'), '7.766');
    assert.equal(showPoints(frac(15533, 200)), '7.767');                 // 7.7665, the half rounds up
    assert.equal(showPoints(frac(15533, 200), 3, 'down'), '7.766');
    assert.equal(showPoints(frac(1, 3)), '0.033');
    assert.equal(showPoints(frac(233, 3), 2), '7.77');
    assert.equal(showPoints(frac(155, 2), 1), '7.8');
    assert.equal(showPoints(frac(155, 2), 1, 'down'), '7.7');
    assert.equal(showPoints(0), '0.000');
  });
});

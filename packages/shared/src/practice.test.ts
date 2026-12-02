import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frac, showPoints, type Sheet } from './score.ts';
import {
  OFFICIAL_ACCURACY_MAX, OFFICIAL_PRESENTATION_MAX, diffOf, itemSpreads, letterOf, meanOf, parseOfficial, showDiff, summarize,
  type PracticeEntry,
} from './practice.ts';

const sheet = (accuracy: number, a: number, b: number, c: number): Sheet => ({ accuracy, presentation: [a, b, c] });

test('reads official scores as typed, up to three decimals', () => {
  assert.deepEqual(parseOfficial('2.37', OFFICIAL_ACCURACY_MAX), frac(237, 10));
  assert.deepEqual(parseOfficial('2,4', OFFICIAL_ACCURACY_MAX), frac(24));
  assert.deepEqual(parseOfficial(' 5 ', OFFICIAL_PRESENTATION_MAX), frac(50));
  assert.deepEqual(parseOfficial('4.933', OFFICIAL_PRESENTATION_MAX), frac(4933, 100));
  assert.equal(showPoints(parseOfficial('4.933', OFFICIAL_PRESENTATION_MAX)!), '4.933');
  assert.deepEqual(parseOfficial('4', OFFICIAL_ACCURACY_MAX), frac(40));
});

test('refuses what is not an official score', () => {
  for (const s of ['', 'abc', '-1', '4.01', '2.3456', '1e2']) assert.equal(parseOfficial(s, OFFICIAL_ACCURACY_MAX), null, s);
  assert.equal(parseOfficial('6.1', OFFICIAL_PRESENTATION_MAX), null);
});

test('compares accuracy and presentation with the panel, exactly', () => {
  const official = { accuracy: parseOfficial('2.37', 40)!, presentation: parseOfficial('4.93', 60)! };
  const d = diffOf(sheet(25, 16, 17, 17), official);       // 2.5 and 5.0
  assert.equal(showDiff(d.accuracy), '+0.130');
  assert.equal(showDiff(d.presentation), '+0.070');
  const e = diffOf(sheet(23, 16, 16, 16), official);       // 2.3 and 4.8
  assert.equal(showDiff(e.accuracy), '-0.070');
  assert.equal(showDiff(e.presentation), '-0.130');
  assert.equal(showDiff(frac(0)), '0.000');
});

test('sums up each person, closest to the panel first', () => {
  const o1 = { accuracy: frac(25), presentation: frac(50) };
  const o2 = { accuracy: frac(30), presentation: frac(55) };
  const entries: PracticeEntry[] = [
    { judgeId: 'a', judgeName: 'A', itemId: 'p1', diff: diffOf(sheet(27, 17, 17, 17), o1) },   // +0.2, +0.1
    { judgeId: 'a', judgeName: 'A', itemId: 'p2', diff: diffOf(sheet(30, 18, 18, 19), o2) },   // 0, 0
    { judgeId: 'b', judgeName: 'B', itemId: 'p1', diff: diffOf(sheet(22, 15, 15, 15), o1) },   // -0.3, -0.5
    { judgeId: 'b', judgeName: 'B', itemId: 'p2', diff: diffOf(sheet(29, 18, 18, 18), o2) },   // -0.1, -0.1
  ];
  const [first, second] = summarize(entries);
  assert.equal(first.judgeName, 'A');
  assert.equal(first.count, 2);
  assert.equal(showDiff(first.accuracy), '+0.100');
  assert.equal(showDiff(first.presentation), '+0.050');
  assert.equal(showPoints(first.spread), '0.150');
  assert.deepEqual(first.worst.map(w => w.itemId), ['p1']);          // p2 was spot on
  assert.equal(second.judgeName, 'B');
  assert.equal(showDiff(second.accuracy), '-0.200');
  assert.equal(showDiff(second.presentation), '-0.300');
  assert.deepEqual(second.worst.map(w => w.itemId), ['p1', 'p2']);
  const items = itemSpreads(entries);
  assert.deepEqual(items.map(i => i.itemId), ['p1', 'p2']);
  assert.equal(showPoints(items[0].spread), '0.550');
});

test('averages everyone who sent and compares the average with the panel', () => {
  const official = { accuracy: parseOfficial('2.37', 40)!, presentation: parseOfficial('4.93', 60)! };
  const m = meanOf([sheet(25, 16, 17, 17), sheet(23, 16, 16, 16), sheet(24, 17, 17, 17)], official)!;
  assert.equal(showPoints(m.accuracy), '2.400');
  assert.equal(showPoints(m.presentation), '4.967');            // (5.0 + 4.8 + 5.1) / 3
  assert.equal(showDiff(m.diff.accuracy), '+0.030');
  assert.equal(showDiff(m.diff.presentation), '+0.037');
  assert.equal(meanOf([], official), null);
});

test('names people A, B, C … on the shared screen', () => {
  assert.deepEqual([0, 1, 25, 26, 27, 51, 52].map(letterOf), ['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA']);
});

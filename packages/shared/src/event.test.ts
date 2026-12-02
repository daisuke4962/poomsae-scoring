// Run with: npm test
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { drawOrder, parseAthletes, rankCategory, slotKey, slotsFor, type Category } from './event.ts';
import { compare, frac, scorePerformance, type PerformanceScore, type Sheet, type Tenths } from './score.ts';

const cat = (over: Partial<Category> = {}): Category => ({
  id: 'c', name: 'Junior', poomsae: ['Koryo', 'Keumgang'], order: 'byAthlete',
  athletes: [{ id: 'a', name: 'A', affiliation: '' }, { id: 'b', name: 'B', affiliation: '' }, { id: 'c', name: 'C', affiliation: '' }],
  reruns: [], ...over,
});

/** A five-judge performance where every judge gave the same accuracy and presentation. */
const perf = (accuracy: Tenths, presentation: Tenths, spread = 0): PerformanceScore => {
  const sheets: Sheet[] = [0, 1, 2, 3, 4].map(k => {
    const p = presentation + (k === 4 ? spread : 0);
    const a = Math.floor(p / 3), r = p - a * 3;
    return { accuracy, presentation: [a + (r > 0 ? 1 : 0), a + (r > 1 ? 1 : 0), a] };
  });
  return scorePerformance(sheets, 'trimmed');
};

describe('the order of performances', () => {
  test('one athlete performs both poomsae in a row', () => {
    assert.deepEqual(slotsFor(cat()).map(s => s.key), ['a:0', 'a:1', 'b:0', 'b:1', 'c:0', 'c:1']);
  });
  test('or everyone performs the first poomsae, then the second', () => {
    assert.deepEqual(slotsFor(cat({ order: 'byRound' })).map(s => s.key), ['a:0', 'b:0', 'c:0', 'a:1', 'b:1', 'c:1']);
  });
  test('re-performances come last, with their own poomsae', () => {
    const s = slotsFor(cat({ poomsae: ['Koryo'], reruns: [{ poomsae: 'Taebaek', athleteIds: ['c', 'a'] }] }));
    assert.deepEqual(s.map(x => `${x.key} ${x.poomsae}`), ['a:0 Koryo', 'b:0 Koryo', 'c:0 Koryo', 'c:r Taebaek', 'a:r Taebaek']);
  });
});

describe('athletes pasted in', () => {
  test('a spreadsheet: tabs, with an entry number column dropped', () => {
    assert.deepEqual(parseAthletes('1\t山田 花子\t大阪\r\n2\t鈴木 一郎\t東京 本町道場\n\n'), [
      { name: '山田 花子', affiliation: '大阪' }, { name: '鈴木 一郎', affiliation: '東京 本町道場' },
    ]);
  });
  test('typed: commas or 「、」, and a name alone', () => {
    assert.deepEqual(parseAthletes('佐藤、神奈川\nKim, Seoul\n田中'), [
      { name: '佐藤', affiliation: '神奈川' }, { name: 'Kim', affiliation: 'Seoul' }, { name: '田中', affiliation: '' },
    ]);
  });
  test('a name that is a number is kept when it stands alone', () => {
    assert.deepEqual(parseAthletes('7'), [{ name: '7', affiliation: '' }]);
  });
});

describe('the draw', () => {
  test('is a permutation, driven by the random source', () => {
    const order = drawOrder([1, 2, 3, 4, 5], () => 0);
    assert.deepEqual([...order].sort(), [1, 2, 3, 4, 5]);
    assert.deepEqual(order, [2, 3, 4, 5, 1]);
    assert.deepEqual(drawOrder([1, 2, 3], n => n - 1), [1, 2, 3]);
  });
});

describe('ranking a category', () => {
  test('on the average of the two poomsae, highest first', () => {
    const scores = new Map([
      [slotKey('a', 0), perf(30, 45)], [slotKey('a', 1), perf(32, 45)],   // 7.6
      [slotKey('b', 0), perf(35, 48)], [slotKey('b', 1), perf(33, 48)],   // 8.2
      [slotKey('c', 0), perf(31, 44)], [slotKey('c', 1), perf(31, 44)],   // 7.5
    ]);
    const rows = rankCategory(cat(), scores, 'average');
    assert.deepEqual(rows.map(r => `${r.place} ${r.name}`), ['1 B', '2 A', '3 C']);
    assert.equal(compare(rows[0].final!, frac(82)), 0);
    assert.equal(compare(rows[0].perPoomsae[0]!, frac(83)), 0);
  });

  test('athletes not finished are listed after, without a place', () => {
    const scores = new Map([[slotKey('a', 0), perf(30, 45)], [slotKey('b', 0), perf(30, 45)], [slotKey('b', 1), perf(30, 45)]]);
    const rows = rankCategory(cat(), scores, 'average');
    assert.deepEqual(rows.map(r => `${r.place} ${r.name}`), ['1 B', 'null A', 'null C']);
    assert.equal(rows[1].perPoomsae[1], null);
  });

  test('level on every count: they share the place until a re-performance separates them', () => {
    const level = new Map([
      [slotKey('a', 0), perf(30, 45)], [slotKey('b', 0), perf(30, 45)], [slotKey('c', 0), perf(36, 50)],
    ]);
    const one = cat({ poomsae: ['Koryo'] });
    let rows = rankCategory(one, level, 'average');
    assert.deepEqual(rows.map(r => `${r.place} ${r.name} ${r.tied}`), ['1 C false', '2 A true', '2 B true']);

    // Only one has re-performed: still level.
    const partly = new Map([...level, [slotKey('b', null), perf(33, 45)]]);
    rows = rankCategory({ ...one, reruns: [{ poomsae: 'Taebaek', athleteIds: ['a', 'b'] }] }, partly, 'average');
    assert.deepEqual(rows.map(r => `${r.place} ${r.name}`), ['1 C', '2 A', '2 B']);

    // Both have: the re-performance alone decides, and the athlete above is untouched.
    const both = new Map([...partly, [slotKey('a', null), perf(31, 45)]]);
    rows = rankCategory({ ...one, reruns: [{ poomsae: 'Taebaek', athleteIds: ['a', 'b'] }] }, both, 'average');
    assert.deepEqual(rows.map(r => `${r.place} ${r.name} ${r.decidedBy} ${r.tied}`),
      ['1 C null false', '2 B final false', '3 A rerun false']);
    assert.equal(compare(rows[1].rerunFinal!, frac(78)), 0);
  });

  test('the sum instead of the average, when the event says so', () => {
    const scores = new Map([[slotKey('a', 0), perf(30, 45)], [slotKey('a', 1), perf(32, 45)]]);
    const rows = rankCategory(cat({ athletes: [{ id: 'a', name: 'A', affiliation: '' }] }), scores, 'sum');
    assert.equal(compare(rows[0].final!, frac(152)), 0);
  });
});

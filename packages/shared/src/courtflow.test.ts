// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cfCategory, cfCourtList, cfCourts, cfSig, cfToday, cfToSend, cfVersionOk, cfWanted, oldStaffLink, parseStaffLink, type CfState,
} from './courtflow.ts';
import type { Category, RankRow } from './event.ts';
import { frac } from './score.ts';

const cf = (): CfState => ({
  settings: { resultEntry: 'both' },
  days: [{ id: 'd1', date: '2026-12-20', courts: 2 }, { id: 'd2', date: '2026-12-21', courts: 3 }],
  plans: { d1: { courts: [['k1', 'p1'], ['p2']] } },
  categories: [
    { id: 'k1', name: 'Kyorugi', event: 'K', format: 'bracket', dayId: '' },
    { id: 'p1', name: 'Poomsae A', event: 'P', format: 'score', dayId: '' },
    { id: 'p2', name: 'Poomsae B', event: 'P', format: 'score', dayId: 'd1' },
    { id: 'p3', name: 'Pair', event: 'P', format: 'score', dayId: 'd2' },
    { id: 'p4', name: 'Bracket', event: 'P', format: 'bracket', dayId: 'd2' },
  ],
  entries: [
    { id: 'e1', event: 'P', type: 'single', athleteIds: ['a1'], label: '', withdrawn: false },
    { id: 'e2', event: 'P', type: 'single', athleteIds: ['a2'], label: '', withdrawn: false },
    { id: 'e3', event: 'P', type: 'single', athleteIds: ['a3'], label: '', withdrawn: true },
    { id: 'e4', event: 'P', type: 'pair', athleteIds: ['a1', 'a2'], label: '', withdrawn: false },
    { id: 'e5', event: 'P', type: 'team', athleteIds: ['a1', 'a2', 'a3'], label: 'Team Blue', withdrawn: false },
  ],
  athletes: [
    { id: 'a1', name: '山田 花子', club: '東京道場' },
    { id: 'a2', name: '佐藤 太郎', club: '東京道場' },
    { id: 'a3', name: '鈴木 一郎', club: '大阪クラブ' },
  ],
  draws: { p1: { slots: ['e2', 'e3', 'e1'], locked: true }, p3: { slots: ['e5', 'e4'], locked: false } },
  assigned: { e1: 'p1', e2: 'p1', e3: 'p1', e4: 'p3', e5: 'p3' },
  scores: {},
});

test('the staff link gives the address and the invitation', () => {
  const inv = 'abcDEF123_-xyzabcDEF123_-xyz0123';
  assert.deepEqual(parseStaffLink(` http://192.168.10.5:8790/staff/#${inv} `), { base: 'http://192.168.10.5:8790', invite: inv });
  assert.deepEqual(parseStaffLink(`http://localhost:8790/staff#${inv}`), { base: 'http://localhost:8790', invite: inv });
  assert.equal(parseStaffLink('http://192.168.10.5:8790/staff/#short'), null);
  assert.equal(parseStaffLink(`http://192.168.10.5:8790/view/#${inv}`), null);
  assert.equal(parseStaffLink('http://192.168.10.5:8790/staff/?k=abcDEF123_-xyz&court=2'), null);
  assert.equal(oldStaffLink('http://192.168.10.5:8790/staff/?k=abcDEF123_-xyz&court=2'), true);
  assert.equal(oldStaffLink(`http://192.168.10.5:8790/staff/#${inv}`), false);
  assert.equal(parseStaffLink(`file:///c:/staff/#${inv}`), null);
  assert.equal(parseStaffLink('not a link'), null);
});

test('Court Flow 0.5.0 or later, or a build from source', () => {
  assert.equal(cfVersionOk('0.3.0'), false);
  assert.equal(cfVersionOk('0.4.0'), false);
  assert.equal(cfVersionOk('0.5.0'), true);
  assert.equal(cfVersionOk('0.10.1'), true);
  assert.equal(cfVersionOk('1.0.0'), true);
  assert.equal(cfVersionOk('dev'), true);
});

test('a court\'s poomsae categories by score, in the plan\'s order; the day by date', () => {
  const s = cf();
  assert.equal(cfToday(s, '2026-12-21'), 'd2');
  assert.equal(cfToday(s, '2027-01-01'), 'd1');
  assert.deepEqual(cfCourtList(s, 'd1', 0).map(c => c.catId), ['p1']);
  assert.deepEqual(cfCourtList(s, 'd1', 1).map(c => c.catId), ['p2']);
  assert.deepEqual(cfCourtList(s, 'd1', 5), []);
  // Not planned yet: every one of the day, whatever the court.
  assert.deepEqual(cfCourtList(s, 'd2', 2).map(c => c.catId), ['p3']);
  assert.equal(cfCourts(s, 'd2'), 3);
});

test('performers in the draw\'s order, withdrawn left out; pairs and teams under their names', () => {
  const s = cf();
  const p1 = cfCategory(s, 'p1')!;
  assert.deepEqual(p1.athletes, [
    { entryId: 'e2', name: '佐藤 太郎', affiliation: '東京道場' },
    { entryId: 'e1', name: '山田 花子', affiliation: '東京道場' },
  ]);
  assert.equal(p1.locked, true);
  const p3 = cfCategory(s, 'p3')!;
  assert.deepEqual(p3.athletes.map(a => [a.name, a.affiliation]), [['Team Blue', '東京道場・大阪クラブ'], ['山田 花子・佐藤 太郎', '東京道場']]);
  assert.equal(p3.locked, false);
  assert.equal(cfCategory(s, 'p4'), null);
  assert.equal(cfCategory(s, 'k1'), null);
  // Not drawn yet: the athletes are there, unordered, and it says so.
  delete s.draws.p1;
  assert.equal(cfCategory(s, 'p1')!.drawn, false);
  // A change in Court Flow shows in the signature.
  const before = cfSig(p1.athletes);
  s.entries[0].withdrawn = true;
  s.draws.p1 = { slots: ['e2', 'e3', 'e1'], locked: true };
  assert.notEqual(cfSig(cfCategory(s, 'p1')!.athletes), before);
});

const row = (athleteId: string, place: number | null, n: number | null, d = 1): RankRow => ({
  athleteId, name: athleteId, affiliation: '', place, final: n === null ? null : frac(n, d), perPoomsae: [], decidedBy: null, tied: false, rerunFinal: null,
});

test('scores to send: three decimals; the place goes along only where scores show the same', () => {
  const c: Category = {
    id: 'x', name: 'X', poomsae: ['Koryo'], order: 'byAthlete', reruns: [],
    athletes: [], cf: { catId: 'p1', entries: { a: 'e1', b: 'e2', c: 'e3', d: 'e4' }, sig: '' },
  };
  // In tenths: 77 = 7.7 points; 23153/300 = 7.7177 -> 7.718; 23154/300 = 7.718; d not finished.
  const ranking = [row('a', 1, 77), row('c', 2, 23154, 300), row('b', 3, 23153, 300), row('d', null, null)];
  const wanted = cfWanted(c, ranking);
  assert.deepEqual(wanted, [
    { entryId: 'e1', score: 7.7 },
    { entryId: 'e3', score: 7.718, tb: 2 },
    { entryId: 'e2', score: 7.718, tb: 3 },
  ]);
  // Only what Court Flow lacks or holds differently; a score typed in at HQ for d stays.
  assert.deepEqual(cfToSend(wanted, {
    e1: { score: 7.7, at: 1 }, e3: { score: 7.718, at: 1 }, e2: { score: 7.718, at: 1, tb: 3 }, e4: { score: 6, at: 1 },
  }), [{ entryId: 'e3', score: 7.718, tb: 2 }]);
  assert.equal(cfToSend(wanted, undefined).length, 3);
  assert.deepEqual(cfWanted({ ...c, cf: undefined }, ranking), []);
});

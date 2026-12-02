// The CSV the host takes home: every seat's score for every performance (who scored what, from which
// seat), and each category's ranking. UTF-8 with a byte order mark and CRLF, so Excel opens the
// Japanese correctly with a double click.
import {
  diffOf, presentationOf, showDiff, showPoints,
  type Category, type Frac, type Official, type PerformanceScore, type RankRow, type Sheet, type Tenths,
} from '@poomsae-scoring/shared';
import type { SavedSeat } from './store.ts';

export type CsvLang = 'en' | 'ja';

const HEAD = {
  results: {
    en: ['Category', 'Order', 'Athlete', 'Affiliation', 'Poomsae', 'Part', 'Seat', 'Judge', 'Accuracy', 'Speed and power',
      'Rhythm and tempo', 'Expression of energy', 'Presentation', 'Typed by host', 'Panel accuracy', 'Panel presentation',
      'Recorder deduction', 'Final', 'Corrections', 'Scored at'],
    ja: ['カテゴリ', '順', '選手', '所属', 'プムセ', '何番目', '席', '審判', '正確性', 'スピードとパワー', 'リズムとテンポ', '気の表現',
      '表現', 'ホストの手入力', '正確性（パネル）', '表現（パネル）', '記録係の減点', '得点', '訂正回数', '採点の時刻'],
  },
  practice: {
    en: ['No.', 'Athlete', 'Poomsae', 'Person', 'Accuracy', 'Speed and power', 'Rhythm and tempo', 'Expression of energy',
      'Presentation', 'Official accuracy', 'Official presentation', 'Accuracy difference', 'Presentation difference',
      'After closing', 'Sent at'],
    ja: ['回', '選手', 'プムセ', '採点した人', '正確性', 'スピードとパワー', 'リズムとテンポ', '気の表現', '表現',
      '公式の正確性', '公式の表現', '正確性の差', '表現の差', '締め切り後', '送った時刻'],
  },
  ranking: {
    en: ['Category', 'Place', 'Athlete', 'Affiliation', 'Poomsae 1', 'Poomsae 2', 'Score', 'Decided by', 'Re-performance'],
    ja: ['カテゴリ', '順位', '選手', '所属', '1つ目', '2つ目', '得点', '決め手', '再演技'],
  },
};

const WORDS = {
  en: { rerun: 're-performance', yes: 'yes', tied: 'tied', presentation: 'presentation', allJudges: 'all judges' },
  ja: { rerun: '再演技', yes: '〇', tied: '同点', presentation: '表現点', allJudges: '全審判の合計' },
};

const cell = (v: string | number | null | undefined) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const tenths = (v: Tenths) => (v / 10).toFixed(1);
const pts = (v: Frac | null) => (v ? showPoints(v) : '');
/** The host PC's local time, as Excel reads it: 2026-12-02 13:12:00. */
function localTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function csv(rows: (string | number | null)[][]): string {
  return '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export interface DoneRecord {
  index: number | null;
  poomsae: string;
  athlete: string;
  affiliation: string;
  seats: SavedSeat[];
  score: PerformanceScore;
  revisions: number;
  scoredAt: string;
}

export function resultsCsv(lang: CsvLang, cats: { category: Category; done: { order: number; d: DoneRecord }[] }[]): string {
  const w = WORDS[lang];
  const rows: (string | number | null)[][] = [HEAD.results[lang]];
  for (const { category, done } of cats) {
    for (const { order, d } of done) {
      const part = d.index === null ? w.rerun : category.poomsae.length > 1 ? d.index + 1 : '';
      for (const s of d.seats) {
        rows.push([
          category.name, order, d.athlete, d.affiliation, d.poomsae, part, s.seat, s.judgeName,
          tenths(s.sheet.accuracy), ...s.sheet.presentation.map(tenths), tenths(presentationOf(s.sheet)), s.byHost ? w.yes : '',
          pts(d.score.accuracy), pts(d.score.presentation), d.score.deduction ? tenths(d.score.deduction) : '', pts(d.score.final),
          d.revisions > 1 ? d.revisions - 1 : '', localTime(d.scoredAt),
        ]);
      }
    }
  }
  return csv(rows);
}

export function rankingCsv(lang: CsvLang, cats: { category: Category; rows: RankRow[] }[]): string {
  const w = WORDS[lang];
  const rows: (string | number | null)[][] = [HEAD.ranking[lang]];
  for (const { category, rows: rank } of cats) {
    for (const r of rank) {
      const by = r.tied ? w.tied : r.decidedBy === 'presentation' ? w.presentation : r.decidedBy === 'allJudges' ? w.allJudges
        : r.decidedBy === 'rerun' ? w.rerun : '';
      rows.push([category.name, r.place, r.name, r.affiliation, pts(r.perPoomsae[0] ?? null), pts(r.perPoomsae[1] ?? null),
        pts(r.final), by, pts(r.rerunFinal)]);
    }
  }
  return csv(rows);
}

export interface PracticeCsvItem {
  n: number; athlete: string; poomsae: string; official: Official | null;
  sent: { judgeName: string; sheet: Sheet; late: boolean; at: string }[];
}

/** Practice: one row per person per performance, with the official score and the difference. */
export function practiceCsv(lang: CsvLang, items: PracticeCsvItem[]): string {
  const rows: (string | number)[][] = [HEAD.practice[lang]];
  for (const it of items) {
    for (const s of it.sent) {
      const d = it.official ? diffOf(s.sheet, it.official) : null;
      rows.push([
        it.n, it.athlete, it.poomsae, s.judgeName,
        tenths(s.sheet.accuracy), ...s.sheet.presentation.map(tenths), tenths(presentationOf(s.sheet)),
        pts(it.official?.accuracy ?? null), pts(it.official?.presentation ?? null),
        d ? showDiff(d.accuracy) : '', d ? showDiff(d.presentation) : '',
        s.late ? WORDS[lang].yes : '', localTime(s.at),
      ]);
    }
  }
  return '\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

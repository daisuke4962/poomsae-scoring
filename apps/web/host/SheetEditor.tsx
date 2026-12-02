// Typing a judge's sheet in on the host PC: from a paper score sheet when a phone has failed, or to
// correct a score afterwards. Figures are typed as on the sheet (3.5, 1.7) and kept in tenths.
import { useState } from 'react';
import { isValidSheet, presentationOf, type Seat, type Sheet } from '@poomsae-scoring/shared';
import type { Dict } from '../src/i18n';
import { tenths } from '../src/format';

export interface Row { seat: Seat; judgeName: string; sheet: Sheet | null }
type Cells = [string, string, string, string];   // accuracy, then the three presentation items

const toCells = (s: Sheet | null): Cells => (s ? [tenths(s.accuracy), ...s.presentation.map(tenths)] as Cells : ['', '', '', '']);
const parse = (v: string): number | null => (/^\s*\d(\.\d)?\s*$/.test(v) ? Math.round(parseFloat(v) * 10) : null);

/** The sheet the cells say, or null when a figure is missing or outside the rules. */
export function sheetOf(c: Cells): Sheet | null {
  const n = c.map(parse);
  if (n.some(x => x === null)) return null;
  const sheet: Sheet = { accuracy: n[0]!, presentation: [n[1]!, n[2]!, n[3]!] };
  return isValidSheet(sheet) ? sheet : null;
}

export function useSheetCells(rows: Row[]) {
  const [cells, setCells] = useState<Record<Seat, Cells>>(() => Object.fromEntries(rows.map(r => [r.seat, toCells(r.sheet)])));
  const sheets = rows.map(r => ({ seat: r.seat, sheet: sheetOf(cells[r.seat]) }));
  const valid = sheets.every(s => s.sheet);
  const set = (seat: Seat, i: number, v: string) =>
    setCells(c => ({ ...c, [seat]: c[seat].map((x, k) => (k === i ? v : x)) as Cells }));
  return { cells, set, sheets: sheets as { seat: Seat; sheet: Sheet }[], valid };
}

export function SheetTable({ t, rows, cells, set }: {
  t: Dict; rows: Row[]; cells: Record<Seat, Cells>; set: (seat: Seat, i: number, v: string) => void;
}) {
  return (
    <div className="table-wrap">
    <table className="scores sheet-edit">
      <thead>
        <tr><th>{t.seat}</th><th>{t.judge}</th><th>{t.accuracy}</th>{t.items.map(x => <th key={x}>{x}</th>)}<th>{t.presentation}</th></tr>
      </thead>
      <tbody>
        {rows.map(r => {
          const sheet = sheetOf(cells[r.seat]);
          return (
            <tr key={r.seat}>
              <td><b>{r.seat}</b></td>
              <td className="small">{r.judgeName}</td>
              {cells[r.seat].map((v, i) => (
                <td key={i}>
                  <input className={'cell' + (parse(v) === null && v !== '' ? ' bad' : '')} inputMode="decimal" value={v}
                    placeholder={i === 0 ? '4.0' : '0.0'} onChange={e => set(r.seat, i, e.target.value)} />
                </td>
              ))}
              <td className="num">{sheet ? tenths(presentationOf(sheet)) : '—'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
    </div>
  );
}

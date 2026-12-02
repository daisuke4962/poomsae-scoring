// The performance under way: call, ready, Shi-jak, the recorder's timer and deductions, the result.
// With nothing under way it offers the next athlete of the chosen category.
import { useState } from 'react';
import {
  recorderTotal,
  type CategoryView, type ClientMessage, type HostView, type PerformanceView, type RecorderDeductions, type ResultView, type Seat,
} from '@poomsae-scoring/shared';
import { fmt, type Dict } from '../src/i18n';
import { partLabel, points, tenths } from '../src/format';
import { Timer } from '../src/Timer';
import { SheetTable, useSheetCells } from './SheetEditor';
import { VideoPane } from '../src/VideoPane';

type Send = (m: ClientMessage) => void;

export function PerformanceCard({ t, view, category, send }: { t: Dict; view: HostView; category: CategoryView | null; send: Send }) {
  const p = view.performance;
  const panelFull = view.panel.seats.every(s => s.judgeId && view.judges.find(j => j.id === s.judgeId)?.status === 'approved');
  const nextUp = <NextUp t={t} category={category} panelFull={panelFull} send={send} />;

  if (!p) return <section className="card"><h2>{t.perfCard}</h2>{nextUp}</section>;

  const total = p.seats.length;
  return (
    <section className="card">
      <h2>{t.perfCard} · {p.category}{partLabel(t, p) && ` · ${partLabel(t, p)}`}</h2>
      <div className="now">
        <div className="athlete-name">{p.athlete}{p.affiliation && <span className="muted"> · {p.affiliation}</span>}</div>
        <div className="poomsae">{p.poomsae}</div>
      </div>
      {/* Online: the host watches too, to keep the time and count boundary exits. */}
      {p.video && p.phase !== 'done' && (
        <VideoPane t={t} performanceId={p.id} video={p.video} phase={p.phase} starts="auto" startedAt={p.timing.startedAt} skew={0} />
      )}
      {view.online && !p.video && !view.settings.live && p.phase !== 'done' && <p className="msg info">{t.noVideo}</p>}
      {p.phase !== 'done' && (
        <div className="seat-chips">
          {p.seats.map(s => {
            const on = p.phase === 'ready' ? p.readySeats.includes(s) : p.sentSeats.includes(s);
            return <span key={s} className={'chip' + (on ? ' on' : '')}>{s}</span>;
          })}
        </div>
      )}
      {p.phase === 'ready' && (
        <>
          <p className="muted">{fmt(t.readyCount, { n: p.readySeats.length, total })}</p>
          <button className="btn primary big" disabled={p.readySeats.length !== total} onClick={() => send({ type: 'start' })}>{t.start}</button>
        </>
      )}
      {p.phase === 'scoring' && (
        <div className="run-row">
          <Timer t={t} timing={p.timing} />
          {p.timing.endedAt === null
            ? <button className="btn primary big" onClick={() => send({ type: 'baro' })}>{t.baro}</button>
            : <span className="big-note">{fmt(t.sentCount, { n: p.sentSeats.length, total })}</span>}
        </div>
      )}
      {p.phase === 'scoring' && <TypeIn t={t} p={p} view={view} send={send} />}
      {p.phase !== 'ready' && <Recorder t={t} p={p} send={send} />}
      {p.result && <Result t={t} result={p.result} />}
      {p.phase === 'done' ? nextUp : (
        <button className="btn sm ghost" onClick={() => { if (confirm(fmt(t.confirmCancel, { athlete: p.athlete }))) send({ type: 'cancel' }); }}>{t.cancel}</button>
      )}
    </section>
  );
}

/** For a judge whose phone has failed: the host types in the paper sheet for that seat. */
function TypeIn({ t, p, view, send }: { t: Dict; p: PerformanceView; view: HostView; send: Send }) {
  const [seat, setSeat] = useState<Seat | null>(null);
  const open = p.seats.filter(s => !p.sentSeats.includes(s));
  if (!open.length) return null;
  const judgeName = (s: Seat) => view.judges.find(j => j.id === view.panel.seats.find(x => x.seat === s)?.judgeId)?.name ?? '';
  return (
    <div className="type-in">
      <div className="row small">
        <span className="muted">{t.typeIn}</span>
        {open.map(s => <button key={s} className="chip" aria-pressed={seat === s} onClick={() => setSeat(seat === s ? null : s)}>{s}</button>)}
      </div>
      {seat && open.includes(seat) && (
        <HandEntry key={seat} t={t} seat={seat} judgeName={judgeName(seat)}
          onEnter={sheet => { send({ type: 'enterScore', seat, sheet }); setSeat(null); }} />
      )}
    </div>
  );
}

function HandEntry({ t, seat, judgeName, onEnter }: {
  t: Dict; seat: Seat; judgeName: string; onEnter: (sheet: { accuracy: number; presentation: [number, number, number] }) => void;
}) {
  const rows = [{ seat, judgeName, sheet: null }];
  const { cells, set, sheets, valid } = useSheetCells(rows);
  return (
    <form className="form" onSubmit={e => { e.preventDefault(); if (valid) onEnter(sheets[0].sheet); }}>
      <SheetTable t={t} rows={rows} cells={cells} set={set} />
      {!valid && <p className="muted small">{t.sheetRule}</p>}
      <button className="btn primary" type="submit" disabled={!valid}>{t.enter}</button>
    </form>
  );
}

function NextUp({ t, category, panelFull, send }: { t: Dict; category: CategoryView | null; panelFull: boolean; send: Send }) {
  if (!category) return <p className="muted">{t.chooseCategory}</p>;
  const slot = category.slots.find(s => s.state === 'waiting');
  if (!slot) return <p className="muted">{t.noNext}</p>;
  const label = partLabel(t, { index: slot.index, poomsaeCount: category.poomsae.length });
  return (
    <div className="next-up">
      <div className="grow">
        <div className="muted small">{t.nextUp} · {category.name}</div>
        <div><b>{slot.athlete}</b>{slot.affiliation && <span className="muted"> · {slot.affiliation}</span>}</div>
        <div className="small">{slot.poomsae}{label && <span className="muted"> · {label}</span>}</div>
      </div>
      <button className="btn primary big" disabled={!panelFull} onClick={() => send({ type: 'call', categoryId: category.id, slot: slot.key })}>{t.call}</button>
      {!panelFull && <p className="msg info full">{t.fillPanel}</p>}
    </div>
  );
}

function Recorder({ t, p, send }: { t: Dict; p: PerformanceView; send: Send }) {
  const set = (r: RecorderDeductions) => send({ type: 'recorder', recorder: r });
  const r = p.recorder;
  const total = recorderTotal(r);
  return (
    <div className="recorder">
      <span className="muted small">{t.recorder}</span>
      <label className="check-row">
        <input type="checkbox" checked={r.time} onChange={e => set({ ...r, time: e.target.checked })} />
        {t.timeDeduction}
      </label>
      <span className="check-row">
        {t.boundary}
        <button className="btn sm" disabled={r.boundary === 0} onClick={() => set({ ...r, boundary: r.boundary - 1 })}>−</button>
        <b className="num">{r.boundary}</b>
        <button className="btn sm" onClick={() => set({ ...r, boundary: r.boundary + 1 })}>+</button>
      </span>
      <b className={total ? 'warn-text' : 'muted'}>−{tenths(total)}</b>
    </div>
  );
}

export function Result({ t, result }: { t: Dict; result: ResultView }) {
  return (
    <div className="result">
      <table className="scores">
        <thead><tr><th>{t.seat}</th><th>{t.judge}</th><th>{t.accuracy}</th><th>{t.presentation}</th></tr></thead>
        <tbody>
          {result.seats.map(s => (
            <tr key={s.seat}>
              <td><b>{s.seat}</b></td>
              <td>{s.judgeName}{s.byHost && <span className="warn-text small"> · {t.byHost}</span>}</td>
              <td className={s.droppedAccuracy ? 'dropped' : ''}>{tenths(s.accuracy)}</td>
              <td className={s.droppedPresentation ? 'dropped' : ''}>{tenths(s.presentation)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><td colSpan={2}>{t.score}</td><td>{points(result.accuracy)}</td><td>{points(result.presentation)}</td></tr>
          {result.deduction > 0 && <tr><td colSpan={2}>{t.recorder}</td><td colSpan={2}>−{tenths(result.deduction)}</td></tr>}
        </tfoot>
      </table>
      <div className="final">{points(result.final)}</div>
      <p className="muted small">{result.method === 'mean' ? t.meanNote : t.droppedNote}</p>
    </div>
  );
}

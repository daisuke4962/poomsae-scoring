// The performance under way: call, ready, Shi-jak, the recorder's timer and deductions, the result.
// With nothing under way it offers the next athlete of the chosen category.
import {
  recorderTotal,
  type CategoryView, type ClientMessage, type HostView, type PerformanceView, type RecorderDeductions, type ResultView,
} from '@poomsae-scoring/shared';
import { fmt, type Dict } from '../src/i18n';
import { partLabel, points, tenths } from '../src/format';
import { Timer } from '../src/Timer';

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
      {p.phase !== 'ready' && <Recorder t={t} p={p} send={send} />}
      {p.result && <Result t={t} result={p.result} />}
      {p.phase === 'done' ? nextUp : (
        <button className="btn sm ghost" onClick={() => { if (confirm(fmt(t.confirmCancel, { athlete: p.athlete }))) send({ type: 'cancel' }); }}>{t.cancel}</button>
      )}
    </section>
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
              <td>{s.judgeName}</td>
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

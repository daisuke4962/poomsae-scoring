// The results screen for the venue's monitor. Shows the athlete and the time while the panel scores,
// then every seat's score and the result, or a category's ranking when the host puts it up. Large
// enough to read across a hall. Read-only; opens on the host PC.
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PROTOCOL_VERSION, type DisplayView } from '@poomsae-scoring/shared';
import { Socket } from '../src/ws';
import { useLang, fmt, type Dict } from '../src/i18n';
import { tenths, points, partLabel } from '../src/format';
import { Timer } from '../src/Timer';
import '../src/styles.css';

function App() {
  const { t } = useLang();
  const [view, setView] = useState<DisplayView | null>(null);
  const sock = useMemo(() => new Socket(() => ({ type: 'hello', role: 'display', protocol: PROTOCOL_VERSION })), []);
  useEffect(() => {
    const off = sock.on(msg => { if (msg.type === 'display') setView(msg.view); });
    sock.start();
    return () => { off(); sock.stop(); };
  }, [sock]);

  return (
    <div className="display">
      {view?.tournament && <div className="display-event">{view.tournament}</div>}
      {view?.ranking ? <Ranking t={t} ranking={view.ranking} /> : <Performance t={t} view={view} />}
    </div>
  );
}

function Performance({ t, view }: { t: Dict; view: DisplayView | null }) {
  const p = view?.performance;
  const r = view?.result;
  if (!p) return <div className="display-wait">{t.waitingNext}</div>;
  const part = partLabel(t, p);
  return (
    <>
      <div className="display-head">
        <div className="display-cat">{p.category}{part && ` · ${part}`}</div>
        <div className="display-athlete">{p.athlete}</div>
        <div className="display-sub">{p.affiliation}{p.affiliation && ' · '}{p.poomsae}</div>
      </div>
      {!r ? (
        <>
          <Timer t={t} timing={p.timing} big />
          {p.phase === 'scoring' && p.timing.endedAt !== null && (
            <div className="display-wait">{fmt(t.scoringNow, { n: p.sentCount, total: p.seats.length })}</div>
          )}
        </>
      ) : (
        <>
          <table className="display-seats">
            <thead><tr><th />{r.seats.map(s => <th key={s.seat}>{s.seat}</th>)}<th className="avg" /></tr></thead>
            <tbody>
              <tr>
                <th>{t.accuracy}</th>
                {r.seats.map(s => <td key={s.seat} className={s.droppedAccuracy ? 'dropped' : ''}>{tenths(s.accuracy)}</td>)}
                <td className="avg">{points(r.accuracy)}</td>
              </tr>
              <tr>
                <th>{t.presentation}</th>
                {r.seats.map(s => <td key={s.seat} className={s.droppedPresentation ? 'dropped' : ''}>{tenths(s.presentation)}</td>)}
                <td className="avg">{points(r.presentation)}</td>
              </tr>
            </tbody>
          </table>
          {r.deduction > 0 && <div className="display-ded">{t.deduction} −{tenths(r.deduction)}</div>}
          <div className="display-final">{points(r.final)}</div>
        </>
      )}
    </>
  );
}

function Ranking({ t, ranking }: { t: Dict; ranking: NonNullable<DisplayView['ranking']> }) {
  const rows = ranking.rows;
  // Fit the whole category on the screen: the type shrinks as the list grows.
  const size = Math.max(1.8, Math.min(6, 64 / (rows.length + 2)));
  return (
    <>
      <div className="display-head">
        <div className="display-athlete">{ranking.category}</div>
        <div className="display-sub">{ranking.poomsae.join(' / ')}</div>
      </div>
      <table className="display-rank" style={{ fontSize: `min(${size}vh, ${(size * 0.55).toFixed(2)}vw)` }}>
        <thead>
          <tr>
            <th>{t.place}</th><th className="left">{t.athlete}</th>
            {ranking.poomsae.length > 1 && ranking.poomsae.map((_, i) => <th key={i}>{fmt(t.nthPoomsae, { n: i + 1 })}</th>)}
            <th>{t.total}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.athleteId} className={r.place === null ? 'waiting' : r.place <= 3 ? 'top' : ''}>
              <td className="place">{r.place ?? '—'}</td>
              <td className="left">{r.name}{r.affiliation && <span className="aff"> {r.affiliation}</span>}</td>
              {ranking.poomsae.length > 1 && r.perPoomsae.map((f, i) => <td key={i} className="sub">{f ? points(f) : '—'}</td>)}
              <td className="total">{r.final ? points(r.final) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

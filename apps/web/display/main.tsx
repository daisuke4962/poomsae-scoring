// The results screen for the venue's monitor. Shows the athlete and the time while the panel scores,
// then every seat's score and the result, or a category's ranking when the host puts it up. Large
// enough to read across a hall. Read-only; opens on the host PC.
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PROTOCOL_VERSION, presentationOf, showDiff, type DisplayView, type Frac, type PracticeDisplayView } from '@poomsae-scoring/shared';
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
      {view?.practice ? <Practice t={t} pd={view.practice} />
        : view?.ranking ? <Ranking t={t} ranking={view.ranking} /> : <Performance t={t} view={view} />}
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

// The type shrinks as the list grows, so everyone fits on the screen.
const fit = (rows: number) => {
  const size = Math.max(1.8, Math.min(5.5, 60 / (rows + 3)));
  return { fontSize: `min(${size}vh, ${(size * 0.5).toFixed(2)}vw)` };
};

/** Practice: the performance being scored, then everyone against the official score; or the summary. */
function Practice({ t, pd }: { t: Dict; pd: PracticeDisplayView }) {
  const lean = (f: Frac) => (f.n > 0 ? t.looser : f.n < 0 ? t.stricter : t.same);
  if (pd.showing === 'summary') {
    return (
      <>
        <div className="display-head"><div className="display-athlete">{t.summaryTitle}</div></div>
        {pd.summary.length === 0 ? <div className="display-wait">{t.noneYet}</div> : (
          <>
            <table className="display-rank" style={fit(pd.summary.length)}>
              <thead>
                <tr><th className="left">{t.person}</th><th>{t.summaryCount}</th><th>{t.accuracy}</th><th>{t.presentation}</th><th>{t.summarySpread}</th></tr>
              </thead>
              <tbody>
                {pd.summary.map((r, i) => (
                  <tr key={i}>
                    <td className="left">{r.name}</td>
                    <td className="sub">{r.count}</td>
                    <td>{showDiff(r.accuracy)} <span className="aff">{lean(r.accuracy)}</span></td>
                    <td>{showDiff(r.presentation)} <span className="aff">{lean(r.presentation)}</span></td>
                    <td className="total">{points(r.spread)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="display-note">{t.summaryNote}</div>
          </>
        )}
      </>
    );
  }
  const it = pd.item;
  if (!it) return <div className="display-wait">{t.practiceWaiting}</div>;
  const head = (
    <div className="display-head">
      <div className="display-cat">{fmt(t.practiceItem, { n: it.n })}{it.poomsae && ` · ${it.poomsae}`}</div>
      {it.athlete && <div className="display-athlete">{it.athlete}</div>}
    </div>
  );
  if (!it.official) {
    return (
      <>
        {head}
        {it.state === 'open'
          ? <div className="display-wait">{fmt(t.pdScoring, { n: it.sentCount, total: it.total })}</div>
          : <><div className="display-closed">{t.pdClosed}</div><div className="display-wait">{t.pdWaitingOfficial}</div></>}
      </>
    );
  }
  return (
    <>
      {head}
      <div className="display-official">
        <span className="muted">{t.officialTitle}</span>
        <span>{t.accuracy} <b>{points(it.official.accuracy)}</b></span>
        <span>{t.presentation} <b>{points(it.official.presentation)}</b></span>
      </div>
      {it.rows.length > 0 && (
        <table className="display-rank" style={fit(it.rows.length + 1)}>
          <thead>
            <tr><th className="left">{t.person}</th><th>{t.accuracy}</th><th>{t.presentation}</th><th>{t.diffAccuracy}</th><th>{t.diffPresentation}</th></tr>
          </thead>
          <tbody>
            {it.rows.map((r, i) => (
              <tr key={i}>
                <td className="left">{r.name}{r.late && <span className="late"> {t.late}</span>}</td>
                <td className="sub">{tenths(r.sheet.accuracy)}</td>
                <td className="sub">{tenths(presentationOf(r.sheet))}</td>
                <td className="total">{showDiff(r.diff.accuracy)}</td>
                <td className="total">{showDiff(r.diff.presentation)}</td>
              </tr>
            ))}
          </tbody>
          {it.mean && (
            <tfoot>
              <tr>
                <td className="left">{t.pdMean}</td>
                <td className="sub">{points(it.mean.accuracy)}</td>
                <td className="sub">{points(it.mean.presentation)}</td>
                <td className="total">{showDiff(it.mean.diff.accuracy)}</td>
                <td className="total">{showDiff(it.mean.diff.presentation)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

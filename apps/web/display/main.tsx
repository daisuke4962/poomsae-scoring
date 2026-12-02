// The results screen for the venue's monitor. Shows the athlete while the panel scores, then every
// seat's score and the result, large enough to read across a hall. Read-only; opens on the host PC.
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PROTOCOL_VERSION, type DisplayView } from '@poomsae-scoring/shared';
import { Socket } from '../src/ws';
import { useLang, fmt } from '../src/i18n';
import { tenths, points } from '../src/format';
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

  const p = view?.performance;
  const r = view?.result;
  if (!p) return <div className="display"><div className="display-wait">{t.waitingNext}</div></div>;
  return (
    <div className="display">
      <div className="display-head">
        <div className="display-athlete">{p.athlete}</div>
        <div className="display-sub">{p.affiliation}{p.affiliation && ' · '}{p.poomsae}</div>
      </div>
      {!r ? (
        <div className="display-wait">{p.phase === 'scoring' ? fmt(t.scoringNow, { n: p.sentCount, total: p.seats.length }) : ''}</div>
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
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

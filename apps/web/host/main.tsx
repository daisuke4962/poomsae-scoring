// The host's screen, on the host PC only. Judges join from the QR code and are approved here; the
// host fills the panel's seats, announces each athlete, starts the performance, and reads the result
// once every seat has sent. The results display (a separate window) shows the same result large.
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  PROTOCOL_VERSION, PANEL_SIZES, RECOGNIZED_POOMSAE,
  type HostView, type JudgeInfo, type PanelSize, type ResultView,
} from '@poomsae-scoring/shared';
import { Socket } from '../src/ws';
import { useLang, fmt, errorText, type Dict } from '../src/i18n';
import { LangSelect } from '../src/LangSelect';
import { tenths, points } from '../src/format';
import '../src/styles.css';

function App() {
  const { lang, setLang, t } = useLang();
  const [view, setView] = useState<HostView | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sock = useMemo(() => new Socket(() => ({ type: 'hello', role: 'host', protocol: PROTOCOL_VERSION })), []);

  useEffect(() => {
    sock.onStatus = setConnected;
    const off = sock.on(msg => {
      if (msg.type === 'host') { setView(msg.view); setError(null); }
      if (msg.type === 'error') setError(msg.code);
    });
    sock.start();
    return () => { off(); sock.stop(); };
  }, [sock]);

  return (
    <div className="host">
      <header className="host-bar">
        <b>{t.appTitle}</b>
        <span className="muted">{view && fmt(t.version, { v: view.appVersion })}</span>
        <span className="spacer" />
        <span className="status"><span className={'dot' + (connected ? ' on' : '')} />{connected ? t.connected : t.notConnected}</span>
        <a className="btn" href="/display/" target="ps-display">{t.openDisplay}</a>
        <LangSelect lang={lang} setLang={setLang} label={t.language} />
      </header>
      {error && <div className="msg err">{errorText(t, error as never)}</div>}
      {view && (
        <main className="host-grid">
          <div className="col">
            <Join t={t} view={view} />
            <Judges t={t} judges={view.judges} approve={(judgeId, ok) => sock.send({ type: 'approve', judgeId, ok })} />
          </div>
          <div className="col">
            <Panel t={t} view={view} setPanel={(size, judgeIds) => sock.send({ type: 'setPanel', size, judgeIds })} />
            <PerformanceCard t={t} view={view} send={m => sock.send(m)} />
            <History t={t} view={view} />
          </div>
        </main>
      )}
    </div>
  );
}

function Join({ t, view }: { t: Dict; view: HostView }) {
  const [pick, setPick] = useState(0);
  const a = view.addresses[pick] ?? view.addresses[0];
  return (
    <section className="card">
      <h2>{t.joinCard}</h2>
      {!a ? <div className="msg err">{t.noAddress}</div> : (
        <>
          <img src={a.qr} alt="QR" className="qr" />
          <div className="url">{a.url}</div>
          <p className="muted small">{t.hostJoinHelp}</p>
          {view.addresses.length > 1 && (
            <div className="row small">
              <span className="muted">{t.otherAddress}</span>
              {view.addresses.map((x, i) => (
                <button key={x.address} className="chip" aria-pressed={i === pick} onClick={() => setPick(i)}>{x.label}</button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Judges({ t, judges, approve }: { t: Dict; judges: JudgeInfo[]; approve: (id: string, ok: boolean) => void }) {
  const status = (j: JudgeInfo) => (j.status === 'pending' ? t.statusPending : j.status === 'approved' ? t.statusApproved : t.statusRejected);
  return (
    <section className="card">
      <h2>{t.judgesCard} · {judges.filter(j => j.status === 'approved').length}</h2>
      {judges.length === 0 && <p className="muted">{t.noJudges}</p>}
      <ul className="list">
        {judges.map(j => (
          <li key={j.id} className={j.status}>
            <span className={'dot' + (j.connected ? ' on' : '')} title={j.connected ? t.online : t.offline} />
            <span className="grow">{j.name}{j.affiliation && <span className="muted"> · {j.affiliation}</span>}</span>
            <span className="muted small">{status(j)}</span>
            {j.status !== 'approved' && <button className="btn sm primary" onClick={() => approve(j.id, true)}>{t.approve}</button>}
            {j.status === 'pending' && <button className="btn sm" onClick={() => approve(j.id, false)}>{t.turnAway}</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Panel({ t, view, setPanel }: { t: Dict; view: HostView; setPanel: (size: PanelSize, ids: (string | null)[]) => void }) {
  const locked = !!view.performance && view.performance.phase !== 'done';
  const approved = view.judges.filter(j => j.status === 'approved');
  const ids = view.panel.seats.map(s => s.judgeId);
  const taken = new Set(ids.filter(Boolean));
  return (
    <section className="card">
      <h2>{t.panelCard}</h2>
      <div className="seg">
        {PANEL_SIZES.map(n => (
          <button key={n} disabled={locked} aria-pressed={view.panel.size === n}
            onClick={() => setPanel(n, Array.from({ length: n }, (_, i) => ids[i] ?? null))}>{fmt(t.panelSize, { n })}</button>
        ))}
      </div>
      <div className="seats">
        {view.panel.seats.map((s, i) => (
          <label key={s.seat} className="seat-row">
            <b>{s.seat}</b>
            <select className="field" disabled={locked} value={s.judgeId ?? ''}
              onChange={e => setPanel(view.panel.size, ids.map((x, k) => (k === i ? e.target.value || null : x)))}>
              <option value="">{t.chooseJudge}</option>
              {approved.filter(j => j.id === s.judgeId || !taken.has(j.id)).map(j => (
                <option key={j.id} value={j.id}>{j.name}{j.affiliation ? ` (${j.affiliation})` : ''}{j.connected ? '' : ` · ${t.offline}`}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {locked && <p className="muted small">{t.panelLocked}</p>}
    </section>
  );
}

function PerformanceCard({ t, view, send }: { t: Dict; view: HostView; send: (m: Parameters<Socket['send']>[0]) => void }) {
  const [athlete, setAthlete] = useState('');
  const [affiliation, setAffiliation] = useState('');
  const [poomsae, setPoomsae] = useState<string>(RECOGNIZED_POOMSAE[0]);
  const p = view.performance;
  const panelFull = view.panel.seats.every(s => s.judgeId && view.judges.find(j => j.id === s.judgeId)?.status === 'approved');

  if (!p || p.phase === 'done') {
    return (
      <>
        {p?.result && <Result t={t} result={p.result} title={`${p.athlete} · ${p.poomsae}`} onNext={() => send({ type: 'next' })} />}
        <section className="card">
          <h2>{t.perfCard}</h2>
          <form className="form" onSubmit={e => {
            e.preventDefault();
            send({ type: 'prepare', athlete, affiliation, poomsae });
            setAthlete(''); setAffiliation('');
          }}>
            <label className="lbl">{t.athlete}<input className="field" value={athlete} onChange={e => setAthlete(e.target.value)} /></label>
            <label className="lbl">{t.affiliation}<input className="field" value={affiliation} onChange={e => setAffiliation(e.target.value)} /></label>
            <label className="lbl">{t.poomsae}
              <select className="field" value={poomsae} onChange={e => setPoomsae(e.target.value)}>
                {RECOGNIZED_POOMSAE.map(x => <option key={x}>{x}</option>)}
              </select>
            </label>
            {!panelFull && <p className="msg info">{t.fillPanel}</p>}
            <button className="btn primary" type="submit" disabled={!panelFull || !athlete.trim()}>{t.announce}</button>
          </form>
        </section>
      </>
    );
  }

  const total = p.seats.length;
  return (
    <section className="card">
      <h2>{t.perfCard}</h2>
      <div className="now">
        <div className="athlete-name">{p.athlete}{p.affiliation && <span className="muted"> · {p.affiliation}</span>}</div>
        <div className="poomsae">{p.poomsae}</div>
      </div>
      <div className="seat-chips">
        {p.seats.map(s => {
          const on = p.phase === 'ready' ? p.readySeats.includes(s) : p.sentSeats.includes(s);
          return <span key={s} className={'chip' + (on ? ' on' : '')}>{s}</span>;
        })}
      </div>
      {p.phase === 'ready' ? (
        <>
          <p className="muted">{fmt(t.readyCount, { n: p.readySeats.length, total })}</p>
          <button className="btn primary big" disabled={p.readySeats.length !== total} onClick={() => send({ type: 'start' })}>{t.start}</button>
        </>
      ) : (
        <p className="big-note">{fmt(t.sentCount, { n: p.sentSeats.length, total })}</p>
      )}
      <button className="btn sm ghost" onClick={() => { if (confirm(fmt(t.confirmCancel, { athlete: p.athlete }))) send({ type: 'cancel' }); }}>{t.cancel}</button>
    </section>
  );
}

function Result({ t, result, title, onNext }: { t: Dict; result: ResultView; title: string; onNext?: () => void }) {
  return (
    <section className="card result">
      <h2>{t.resultCard} · {title}</h2>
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
        </tfoot>
      </table>
      <div className="final">{points(result.final)}</div>
      <p className="muted small">{result.method === 'mean' ? t.meanNote : t.droppedNote}</p>
      {onNext && <button className="btn primary" onClick={onNext}>{t.next}</button>}
    </section>
  );
}

function History({ t, view }: { t: Dict; view: HostView }) {
  if (!view.history.length) return null;
  return (
    <section className="card">
      <h2>{t.historyCard}</h2>
      <table className="scores">
        <tbody>
          {[...view.history].reverse().map((h, i) => (
            <tr key={h.performance.id + i}>
              <td>{h.performance.athlete}</td>
              <td className="muted">{h.performance.poomsae}</td>
              <td className="num"><b>{points(h.result.final)}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

// The host's screen, on the host PC only. Judges join from the QR code and are approved here; the
// host fills the panel's seats, sets up the categories, calls each athlete, starts the performance,
// keeps the recorder's time and deductions, and reads the result and the ranking. The results display
// (a separate window) shows the same large.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  PROTOCOL_VERSION, PANEL_SIZES, videoOf,
  type ClientMessage, type HostView, type JudgeInfo, type PanelSize,
} from '@poomsae-scoring/shared';
import { Socket } from '../src/ws';
import { useLang, fmt, errorText, type Dict } from '../src/i18n';
import { LangSelect } from '../src/LangSelect';
import { PerformanceCard } from './Running';
import { CategoriesCard, TournamentCard } from './Tournament';
import { CourtFlowCard } from './CourtFlow';
import { PracticeCard, PracticeDisplayCard, PracticeRecordCard, PracticeSummaryCard } from './Practice';
import '../src/styles.css';

function App() {
  const { lang, setLang, t } = useLang();
  const [view, setView] = useState<HostView | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sock = useMemo(() => new Socket(() => ({ type: 'hello', role: 'host', protocol: PROTOCOL_VERSION })), []);
  const send = (m: ClientMessage) => sock.send(m);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [help, setHelp] = useState(false);

  // A newly added category is selected, so its athletes can be called straight away.
  const count = useRef(0);
  useEffect(() => {
    const n = view?.categories.length ?? 0;
    if (view && n > count.current && count.current > 0) setSelectedId(view.categories[n - 1].id);
    count.current = n;
  }, [view]);
  const categories = view?.categories ?? [];
  const selected = categories.find(c => c.id === selectedId)
    ?? categories.find(c => c.id === view?.performance?.categoryId) ?? categories[0] ?? null;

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
        {view?.settings.name && <span>{view.settings.name}</span>}
        <span className="muted">{view && fmt(t.version, { v: view.appVersion })}</span>
        <span className="spacer" />
        {view && (
          <div className="seg mode">
            <button aria-pressed={view.mode === 'tournament'} onClick={() => send({ type: 'setMode', mode: 'tournament' })}>{t.modeTournament}</button>
            {/* Not while an athlete of the tournament is called or performing. */}
            <button aria-pressed={view.mode === 'practice'} disabled={view.mode !== 'practice' && !!view.performance && view.performance.phase !== 'done'}
              onClick={() => send({ type: 'setMode', mode: 'practice' })}>{t.modePractice}</button>
          </div>
        )}
        <span className="status"><span className={'dot' + (connected ? ' on' : '')} />{connected ? t.connected : t.notConnected}</span>
        <button className="btn" aria-pressed={help} onClick={() => setHelp(!help)}>{t.helpButton}</button>
        <a className="btn" href="/display/" target="ps-display">{t.openDisplay}</a>
        <LangSelect lang={lang} setLang={setLang} label={t.language} />
      </header>
      {error && <div className="msg err">{errorText(t, error as never)}</div>}
      {help && <Help t={t} close={() => setHelp(false)} />}
      {view && view.mode === 'practice' && (
        <main className="host-grid">
          <div className="col">
            <Join t={t} view={view} send={send} />
            <Judges t={t} judges={view.judges} approve={(judgeId, ok) => send({ type: 'approve', judgeId, ok })} />
            <PracticeDisplayCard t={t} view={view} send={send} />
            <PracticeRecordCard t={t} view={view} send={send} />
          </div>
          <div className="col">
            <PracticeCard t={t} view={view} send={send} />
            <PracticeSummaryCard t={t} view={view} send={send} />
          </div>
        </main>
      )}
      {view && view.mode === 'tournament' && (
        <main className="host-grid">
          <div className="col">
            <Join t={t} view={view} send={send} />
            <Judges t={t} judges={view.judges} approve={(judgeId, ok) => send({ type: 'approve', judgeId, ok })} />
            <Panel t={t} view={view} setPanel={(size, judgeIds) => send({ type: 'setPanel', size, judgeIds })} />
            <TournamentCard t={t} settings={view.settings} record={view.record} busy={!!view.performance && view.performance.phase !== 'done'} send={send} />
            <CourtFlowCard t={t} cf={view.courtFlow} select={setSelectedId} send={send} />
          </div>
          <div className="col">
            <PerformanceCard t={t} view={view} category={selected} send={send} />
            <CategoriesCard t={t} view={view} selected={selected} select={setSelectedId} send={send} />
          </div>
        </main>
      )}
    </div>
  );
}

function Help({ t, close }: { t: Dict; close: () => void }) {
  return (
    <section className="card help">
      <div className="row"><h2 className="grow">{t.helpButton}</h2><button className="btn sm" onClick={close}>{t.close}</button></div>
      <div className="help-grid">
        {t.help.map(h => (
          <div key={h.title}>
            <b>{h.title}</b>
            <ol>{h.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          </div>
        ))}
      </div>
    </section>
  );
}

/** How judges join: the venue's router (a QR code per address), or the online link from anywhere. */
function Join({ t, view, send }: { t: Dict; view: HostView; send: (m: ClientMessage) => void }) {
  const [pick, setPick] = useState(0);
  const [copied, setCopied] = useState(false);
  const a = view.addresses[pick] ?? view.addresses[0];
  const tn = view.tunnel;
  const copy = () => {
    if (!tn.url) return;
    navigator.clipboard.writeText(tn.url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {});
  };
  return (
    <section className="card">
      <h2>{t.joinCard}</h2>
      <div className="seg">
        <button aria-pressed={!view.online} onClick={() => view.online && send({ type: 'setOnline', on: false })}>{t.netVenue}</button>
        <button aria-pressed={view.online} onClick={() => send({ type: 'setOnline', on: true })}>{t.netOnline}</button>
      </div>
      {view.online ? (
        tn.state === 'up' && tn.url && tn.qr ? (
          <>
            <img src={tn.qr} alt="QR" className="qr" />
            <div className="url">{tn.url}</div>
            <div className="row"><button className="btn sm" onClick={copy}>{copied ? t.copied : t.copyLink}</button></div>
            <p className="muted small">{t.onlineJoinHelp}</p>
          </>
        ) : tn.state === 'error' ? (
          <>
            <div className="msg err">{tn.error === 'missing' ? t.tunnelMissing : fmt(t.tunnelFailed, { why: tn.error ?? '' })}</div>
            {tn.error !== 'missing' && <div className="row"><button className="btn sm" onClick={() => send({ type: 'setOnline', on: true })}>{t.tryAgain}</button></div>}
          </>
        ) : <p className="muted">{t.tunnelStarting}</p>
      ) : !a ? <div className="msg err">{t.noAddress}</div> : (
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
      <LiveLink t={t} view={view} send={send} />
    </section>
  );
}

/** The event's YouTube live stream, shown on every approved judge's phone. */
function LiveLink({ t, view, send }: { t: Dict; view: HostView; send: (m: ClientMessage) => void }) {
  const cur = view.settings.live;
  const [text, setText] = useState(cur);
  useEffect(() => setText(cur), [cur]);
  const typed = text.trim();
  const ok = typed === '' || !!videoOf(typed);
  return (
    <form className="form live-link" onSubmit={e => { e.preventDefault(); if (ok && typed !== cur) send({ type: 'settings', settings: { live: typed } }); }}>
      <label className="lbl">{t.liveTitle}
        <input className={'field' + (ok ? '' : ' bad')} value={text} placeholder="https://www.youtube.com/live/…" onChange={e => setText(e.target.value)} />
      </label>
      <span className="muted small">{cur ? t.liveOnNote : t.liveHint}</span>
      <div className="row">
        <button className="btn sm primary" type="submit" disabled={!ok || typed === cur}>{t.liveSave}</button>
        {cur && <button className="btn sm" type="button" onClick={() => send({ type: 'settings', settings: { live: '' } })}>{t.liveClear}</button>}
      </div>
    </form>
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
            <span className="grow">{j.name}{j.affiliation && <span className="muted"> · {j.affiliation}</span>}{j.remote && <span className="muted small"> · {t.remote}</span>}</span>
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

createRoot(document.getElementById('root')!).render(<App />);

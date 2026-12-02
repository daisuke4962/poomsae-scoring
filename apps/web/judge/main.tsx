// The judge's phone. Joins with a name, waits for the host's approval, and scores when its seat is
// on the panel: accuracy deductions during the performance, the three presentation items after it,
// then a check screen, then Send. Nothing is final until Send, and every press can be taken back.
// Online, the performance's video plays above the scoring (VideoPane).
import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  PROTOCOL_VERSION, ITEM_MAX, MINOR, MAJOR, RESTART, accuracyFrom,
  type Deduction, type JudgeView, type Sheet, type Tenths,
} from '@poomsae-scoring/shared';
import { Socket } from '../src/ws';
import { useLang, fmt, errorText, type Dict } from '../src/i18n';
import { LangSelect } from '../src/LangSelect';
import { deviceKey } from '../src/deviceKey';
import { tenths, partLabel } from '../src/format';
import { VideoPane, type VideoStatus } from '../src/VideoPane';
import { keepScreenOn } from '../src/wakeLock';
import '../src/styles.css';

const SESSION = new URLSearchParams(location.search).get('s') ?? '';
const KEY = deviceKey();

// What this phone has pressed for the athlete in front of it. Kept on the phone, so a reload or a
// dropped connection mid-performance loses nothing.
interface Draft { performanceId: string; deductions: Deduction[]; items: (Tenths | null)[]; stage: 'edit' | 'check'; submitted: boolean }
const DRAFT_KEY = 'ps.draft';
function loadDraft(): Draft | null {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; }
}
function saveDraft(d: Draft | null) {
  try { if (d) localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); else localStorage.removeItem(DRAFT_KEY); } catch { /* not kept */ }
}
const freshDraft = (performanceId: string): Draft => ({ performanceId, deductions: [], items: [null, null, null], stage: 'edit', submitted: false });
const sheetOf = (d: Draft): Sheet | null =>
  d.items.every(v => v !== null) ? { accuracy: accuracyFrom(d.deductions), presentation: d.items as Sheet['presentation'] } : null;
const submitId = (performanceId: string) => `${performanceId}:${KEY.slice(0, 12)}`;

function loadProfile() {
  try { return { name: localStorage.getItem('ps.name') ?? '', affiliation: localStorage.getItem('ps.affiliation') ?? '' }; }
  catch { return { name: '', affiliation: '' }; }
}

function App() {
  const { lang, setLang, t } = useLang();
  const [profile, setProfile] = useState(loadProfile);
  const [joined, setJoined] = useState(() => !!loadProfile().name);
  const [view, setView] = useState<JudgeView | null>(null);
  const [connected, setConnected] = useState(false);
  const [unsent, setUnsent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraftState] = useState<Draft | null>(loadDraft);
  const [skew, setSkew] = useState(0);
  const [videoStatus, setVideoStatus] = useState<VideoStatus>('ready');
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const setDraft = (d: Draft | null) => { saveDraft(d); setDraftState(d); };

  const sock = useMemo(() => new Socket(() => ({
    type: 'hello', role: 'judge', protocol: PROTOCOL_VERSION, session: SESSION, key: KEY,
    name: profileRef.current.name, affiliation: profileRef.current.affiliation,
  })), []);

  useEffect(() => {
    if (!joined) return;
    sock.onStatus = setConnected;
    sock.onPending = setUnsent;
    const off = sock.on(msg => {
      if (msg.type === 'judge') { setView(msg.view); setSkew(msg.view.serverNow - Date.now()); setError(null); }
      if (msg.type === 'error') setError(errorText(tRef.current, msg.code));
    });
    sock.start();
    return () => { off(); sock.stop(); };
  }, [joined, sock]);
  const tRef = useRef<Dict>(t);
  tRef.current = t;

  // Keep the draft in step with the athlete the server says is up.
  const perf = view?.performance ?? null;
  useEffect(() => {
    if (!perf) return;
    if (!draft || draft.performanceId !== perf.id) setDraft(freshDraft(perf.id));
  }, [perf?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sent before the connection dropped (or the page reloaded) but not yet held by the server: send again.
  useEffect(() => {
    if (!perf || perf.phase !== 'scoring' || view?.sent || !draft?.submitted || draft.performanceId !== perf.id) return;
    const sheet = sheetOf(draft);
    if (sheet) sock.sendReliable({ type: 'submit', id: submitId(perf.id), performanceId: perf.id, sheet });
  }, [perf?.id, perf?.phase, view?.sent, draft?.submitted]); // eslint-disable-line react-hooks/exhaustive-deps

  function join(e: React.FormEvent) {
    e.preventDefault();
    const name = profile.name.trim();
    if (!name) { setError(t.errName); return; }
    try { localStorage.setItem('ps.name', name); localStorage.setItem('ps.affiliation', profile.affiliation.trim()); } catch { /* not kept */ }
    setProfile({ name, affiliation: profile.affiliation.trim() });
    setError(null);
    setJoined(true);
    keepScreenOn();
  }

  const bar = (
    <div className="bar">
      <span><span className={'dot' + (connected ? ' on' : '')} /> {view?.me.name ?? t.appTitle}{view?.seat ? <b> · {view.seat}</b> : null}</span>
      <span className="row">
        {unsent > 0 && <span className="warn-text">{fmt(t.unsent, { n: unsent })}</span>}
        <LangSelect lang={lang} setLang={setLang} label={t.language} />
      </span>
    </div>
  );

  if (!joined) {
    return (
      <div className="judge">
        {bar}
        <form className="pane" onSubmit={join}>
          <h1>{t.joinTitle}</h1>
          <p className="muted">{t.joinHelp}</p>
          <label className="lbl">{t.name}
            <input className="field" value={profile.name} maxLength={40} autoComplete="name"
              onChange={e => setProfile({ ...profile, name: e.target.value })} />
          </label>
          <label className="lbl">{t.affiliation}
            <input className="field" value={profile.affiliation} maxLength={40}
              onChange={e => setProfile({ ...profile, affiliation: e.target.value })} />
          </label>
          {error && <div className="msg err">{error}</div>}
          <button className="btn primary wide" type="submit">{t.join}</button>
        </form>
      </div>
    );
  }

  const body = (() => {
    if (!view) return <p className="muted center">{t.notConnected}</p>;
    if (view.me.status === 'pending') return <p className="big-note">{t.pending}</p>;
    if (view.me.status === 'rejected') return <p className="big-note">{t.rejected}</p>;
    if (!perf) {
      return (
        <>
          <p className="big-note">{view.seat ? fmt(t.onPanel, { seat: view.seat }) : t.offPanel}</p>
          {location.protocol === 'http:' && <p className="msg info">{t.lockHint}</p>}
        </>
      );
    }
    const head = (
      <div className="athlete">
        <div className="muted">{t.nextAthlete} · {view.seat} · {perf.category}</div>
        <div className="athlete-name">{perf.athlete}{perf.affiliation && <span className="muted"> · {perf.affiliation}</span>}</div>
        <div className="poomsae">{perf.poomsae}{partLabel(t, perf) && <span className="muted"> · {partLabel(t, perf)}</span>}</div>
      </div>
    );
    if (perf.phase === 'ready') {
      return (
        <>
          {head}
          {view.ready
            ? <p className="big-note">{t.readyWait}</p>
            : <button className="btn primary huge" disabled={!!perf.video && videoStatus === 'loading'}
                onClick={() => { keepScreenOn(); sock.send({ type: 'ready', performanceId: perf.id }); }}>{t.readyBtn}</button>}
        </>
      );
    }
    if (view.sent) {
      return (
        <>
          {head}
          <p className="big-note">{perf.phase === 'done' ? t.allIn : t.sentWait}</p>
          <OwnScore t={t} sheet={view.sent} />
        </>
      );
    }
    if (perf.phase === 'done') return <>{head}<p className="big-note">{t.allIn}</p></>;
    if (!draft || draft.performanceId !== perf.id) return null;
    if (draft.submitted) return <>{head}<p className="big-note">{t.sentWait}</p></>;
    return <Scoring t={t} draft={draft} setDraft={setDraft} head={head} onSend={sheet => {
      setDraft({ ...draft, submitted: true });
      sock.sendReliable({ type: 'submit', id: submitId(perf.id), performanceId: perf.id, sheet });
    }} />;
  })();

  return (
    <div className="judge">
      {bar}
      <div className="pane">
        {error && <div className="msg err">{error}</div>}
        {perf?.video && perf.phase !== 'done' && view?.me.status === 'approved' && (
          <VideoPane t={t} performanceId={perf.id} video={perf.video} phase={perf.phase}
            starts={perf.playback === 'host' ? 'auto' : 'button'} startedAt={perf.startedAt} skew={skew} onStatus={setVideoStatus} />
        )}
        {body}
      </div>
    </div>
  );
}

function Scoring({ t, draft, setDraft, head, onSend }: {
  t: Dict; draft: Draft; setDraft: (d: Draft) => void; head: React.ReactNode; onSend: (s: Sheet) => void;
}) {
  const accuracy = accuracyFrom(draft.deductions);
  const sheet = sheetOf(draft);
  const press = (d: Deduction) => setDraft({ ...draft, deductions: [...draft.deductions, d] });
  const undo = () => setDraft({ ...draft, deductions: draft.deductions.slice(0, -1) });
  const choose = (item: number, v: Tenths) => setDraft({ ...draft, items: draft.items.map((x, i) => (i === item ? v : x)) });

  if (draft.stage === 'check' && sheet) {
    const pres = sheet.presentation[0] + sheet.presentation[1] + sheet.presentation[2];
    return (
      <>
        {head}
        <h2 className="check-title">{t.checkTitle}</h2>
        <div className="check">
          <div><span>{t.accuracy}</span><b>{tenths(sheet.accuracy)}</b></div>
          <div><span>{t.presentation}</span><b>{tenths(pres)}</b></div>
          <ul className="check-items">
            {t.items.map((label, i) => <li key={label}><span>{label}</span><span>{tenths(sheet.presentation[i])}</span></li>)}
          </ul>
        </div>
        <button className="btn wide" onClick={() => setDraft({ ...draft, stage: 'edit' })}>{t.back}</button>
        {/* Kept apart from everything else, so it is never pressed by accident. */}
        <div className="send-gap" />
        <button className="btn primary huge" onClick={() => onSend(sheet)}>{t.send}</button>
      </>
    );
  }

  return (
    <>
      {head}
      <section className="acc">
        <div className="acc-head">
          <span>{t.accuracy}</span>
          <b className="acc-value">{tenths(accuracy)}</b>
          <span className="muted">{fmt(t.pressCount, { n: draft.deductions.length })}</span>
        </div>
        <div className="acc-buttons">
          <button className="ded" onClick={() => press(MINOR)}>{t.minor}</button>
          <button className="ded" onClick={() => press(MAJOR)}>{t.major}</button>
          <button className="ded small" onClick={() => press(RESTART)}>{t.restart}</button>
          <button className="ded small undo" disabled={!draft.deductions.length} onClick={undo}>{t.undoLast}</button>
        </div>
      </section>
      <section className="pres">
        <div className="pres-head">{t.presentation}</div>
        {t.items.map((label, item) => (
          <div className="item" key={label}>
            <div className="item-head"><span>{label}</span><b>{draft.items[item] === null ? '—' : tenths(draft.items[item]!)}</b></div>
            <div className="steps">
              {Array.from({ length: ITEM_MAX + 1 }, (_, v) => (
                <button key={v} aria-pressed={draft.items[item] === v} onClick={() => choose(item, v)}>{tenths(v)}</button>
              ))}
            </div>
          </div>
        ))}
      </section>
      {!sheet && <p className="muted center">{t.chooseAll}</p>}
      <button className="btn primary huge" disabled={!sheet} onClick={() => setDraft({ ...draft, stage: 'check' })}>{t.review}</button>
    </>
  );
}

function OwnScore({ t, sheet }: { t: Dict; sheet: Sheet }) {
  const pres = sheet.presentation[0] + sheet.presentation[1] + sheet.presentation[2];
  return (
    <div className="check small">
      <div className="muted">{t.yourScore}</div>
      <div><span>{t.accuracy}</span><b>{tenths(sheet.accuracy)}</b></div>
      <div><span>{t.presentation}</span><b>{tenths(pres)}</b></div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

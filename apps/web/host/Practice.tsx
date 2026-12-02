// Practice: everyone approved scores the same performance, usually from an official live stream, and
// compares with the official panel. The host opens the scoring when the performance starts, closes it
// before the official score shows, then types the official score in. There are no seats and no
// recorder: only accuracy and presentation are compared.
import { useState } from 'react';
import {
  OFFICIAL_ACCURACY_MAX, OFFICIAL_PRESENTATION_MAX, RECOGNIZED_POOMSAE, parseOfficial, presentationOf, showDiff, showPoints,
  type ClientMessage, type Frac, type HostView, type PracticeItemView,
} from '@poomsae-scoring/shared';
import { fmt, type Dict } from '../src/i18n';
import { tenths } from '../src/format';

type Send = (m: ClientMessage) => void;

const lean = (t: Dict, f: Frac) => (f.n > 0 ? t.looser : f.n < 0 ? t.stricter : t.same);
const itemName = (t: Dict, it: PracticeItemView) =>
  [fmt(t.practiceItem, { n: it.n }), it.athlete, it.poomsae].filter(Boolean).join(' · ');

export function PracticeCard({ t, view, send }: { t: Dict; view: HostView; send: Send }) {
  const items = view.practice.items;
  const cur = items[items.length - 1] ?? null;
  // Who is taking part: approved and here, or already sent (a phone may drop out after sending).
  const people = view.judges.filter(j => j.status === 'approved' && (j.connected || cur?.sentIds.includes(j.id)));
  return (
    <section className="card">
      <h2>{t.practiceCard}</h2>
      <p className="muted small">{t.practiceIntro}</p>
      {cur && (
        <div className="practice-now">
          <b>{itemName(t, cur)}</b>
          {cur.state === 'open' ? (
            <>
              <div className="seat-chips">
                {people.map(j => <span key={j.id} className={'chip' + (cur.sentIds.includes(j.id) ? ' on' : '')}>{j.name}</span>)}
              </div>
              <div className="row">
                <span className="big-note grow">{fmt(t.practiceSent, { n: cur.sentIds.length, total: people.length })}</span>
                <button className="btn primary big" onClick={() => send({ type: 'practiceClose' })}>{t.practiceClose}</button>
              </div>
            </>
          ) : cur.official ? (
            <ItemResult t={t} it={cur} send={send} />
          ) : (
            <>
              <p className="muted small">{fmt(t.practiceSent, { n: cur.sentIds.length, total: people.length })}</p>
              <OfficialForm t={t} it={cur} send={send} />
              <ItemTable t={t} it={cur} />
            </>
          )}
        </div>
      )}
      {(!cur || cur.state === 'closed') && <OpenForm key={cur?.id ?? 'first'} t={t} last={cur} send={send} />}
    </section>
  );
}

function OpenForm({ t, last, send }: { t: Dict; last: PracticeItemView | null; send: Send }) {
  const [athlete, setAthlete] = useState('');
  // Often the same poomsae for a while, so it carries over.
  const [poomsae, setPoomsae] = useState(last?.poomsae ?? '');
  return (
    <form className="form open-form" onSubmit={e => { e.preventDefault(); send({ type: 'practiceOpen', athlete, poomsae }); }}>
      <div className="two">
        <label className="lbl">{t.practiceAthlete}
          <input className="field" value={athlete} onChange={e => setAthlete(e.target.value)} />
        </label>
        <label className="lbl">{t.practicePoomsae}
          <input className="field" list="practice-poomsae" value={poomsae} onChange={e => setPoomsae(e.target.value)} />
        </label>
      </div>
      <datalist id="practice-poomsae">{RECOGNIZED_POOMSAE.map(p => <option key={p} value={p} />)}</datalist>
      <button className="btn primary big" type="submit">{t.practiceOpen}</button>
    </form>
  );
}

function OfficialForm({ t, it, send, done }: { t: Dict; it: PracticeItemView; send: Send; done?: () => void }) {
  const [acc, setAcc] = useState(it.official ? showPoints(it.official.accuracy) : '');
  const [pres, setPres] = useState(it.official ? showPoints(it.official.presentation) : '');
  const okA = parseOfficial(acc, OFFICIAL_ACCURACY_MAX), okP = parseOfficial(pres, OFFICIAL_PRESENTATION_MAX);
  return (
    <form className="form" onSubmit={e => {
      e.preventDefault();
      if (!okA || !okP) return;
      send({ type: 'practiceOfficial', itemId: it.id, accuracy: acc, presentation: pres });
      done?.();
    }}>
      <b>{t.officialTitle}</b>
      <div className="two">
        <label className="lbl">{t.accuracy}
          <input className={'field' + (acc && !okA ? ' bad' : '')} inputMode="decimal" placeholder="2.37" value={acc} onChange={e => setAcc(e.target.value)} autoFocus />
        </label>
        <label className="lbl">{t.presentation}
          <input className={'field' + (pres && !okP ? ' bad' : '')} inputMode="decimal" placeholder="4.93" value={pres} onChange={e => setPres(e.target.value)} />
        </label>
      </div>
      <span className="muted small">{t.officialHint}</span>
      <div className="row"><button className="btn primary" type="submit" disabled={!okA || !okP}>{t.officialEnter}</button></div>
    </form>
  );
}

/** A closed performance with its official score: everyone's difference, and the official score can be corrected. */
function ItemResult({ t, it, send }: { t: Dict; it: PracticeItemView; send: Send }) {
  const [fixing, setFixing] = useState(false);
  return (
    <>
      <div className="row">
        <span className="grow">{t.officialTitle}: <b>{t.accuracy} {showPoints(it.official!.accuracy)}</b> · <b>{t.presentation} {showPoints(it.official!.presentation)}</b></span>
        <button className="btn sm ghost" aria-pressed={fixing} onClick={() => setFixing(!fixing)}>{t.officialFix}</button>
      </div>
      {fixing && <OfficialForm t={t} it={it} send={send} done={() => setFixing(false)} />}
      <ItemTable t={t} it={it} />
    </>
  );
}

function ItemTable({ t, it }: { t: Dict; it: PracticeItemView }) {
  if (!it.rows.length) return null;
  return (
    <div className="table-wrap">
      <table className="scores">
        <thead>
          <tr>
            <th>{t.person}</th><th className="num">{t.accuracy}</th><th className="num">{t.presentation}</th>
            {it.official && <><th className="num">{t.diffAccuracy}</th><th className="num">{t.diffPresentation}</th></>}
          </tr>
        </thead>
        <tbody>
          {it.rows.map(r => (
            <tr key={r.judgeId}>
              <td>{r.judgeName}{r.late && <span className="warn-text small"> · {t.late}</span>}</td>
              <td className="num">{tenths(r.sheet.accuracy)}</td>
              <td className="num">{tenths(presentationOf(r.sheet))}</td>
              {r.diff && <><td className="num"><b>{showDiff(r.diff.accuracy)}</b></td><td className="num"><b>{showDiff(r.diff.presentation)}</b></td></>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Everyone's leaning against the panel, the performances furthest off, and every performance so far. */
export function PracticeSummaryCard({ t, view, send }: { t: Dict; view: HostView; send: Send }) {
  const { summary, spreads, items } = view.practice;
  const [open, setOpen] = useState<string | null>(null);
  const byId = new Map(items.map(it => [it.id, it]));
  const shown = items.find(it => it.id === open);
  return (
    <section className="card">
      <h2>{t.summaryTitle}</h2>
      {summary.length === 0 ? <p className="muted">{t.noneYet}</p> : (
        <>
          <div className="table-wrap">
            <table className="scores">
              <thead>
                <tr><th>{t.person}</th><th className="num">{t.summaryCount}</th><th className="num">{t.accuracy}</th>
                  <th className="num">{t.presentation}</th><th className="num">{t.summarySpread}</th></tr>
              </thead>
              <tbody>
                {summary.map(s => (
                  <tr key={s.judgeId}>
                    <td>{s.judgeName}</td>
                    <td className="num">{s.count}</td>
                    <td className="num nowrap">{showDiff(s.accuracy)} <span className="muted small">{lean(t, s.accuracy)}</span></td>
                    <td className="num nowrap">{showDiff(s.presentation)} <span className="muted small">{lean(t, s.presentation)}</span></td>
                    <td className="num">{showPoints(s.spread)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">{t.summaryNote}</p>
          <b className="small">{t.worstItems}</b>
          <ul className="plain small">
            {spreads.slice(0, 3).filter(s => s.spread.n !== 0).map(s => {
              const it = byId.get(s.itemId);
              return it && <li key={s.itemId}>{fmt(t.worstItem, { item: itemName(t, it), spread: showPoints(s.spread), n: s.count })}</li>;
            })}
          </ul>
        </>
      )}
      {items.length > 0 && (
        <>
          <b className="small">{t.historyTitle}</b>
          <table className="scores">
            <tbody>
              {[...items].reverse().map(it => (
                <tr key={it.id} className={open === it.id ? 'editing' : ''}>
                  <td>{itemName(t, it)}</td>
                  <td className="small nowrap">{it.official ? `${showPoints(it.official.accuracy)} / ${showPoints(it.official.presentation)}` : <span className="muted">{t.officialNone}</span>}</td>
                  <td className="num muted small">{it.sentIds.length}</td>
                  <td className="num">
                    {it.state === 'closed' && (
                      <button className="btn sm ghost inline" aria-pressed={open === it.id} onClick={() => setOpen(open === it.id ? null : it.id)}>{t.officialFix}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown && (
            <div className="correction">
              <OfficialForm key={shown.id} t={t} it={shown} send={send} done={() => setOpen(null)} />
              <ItemTable t={t} it={shown} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** Practice's own record, apart from the tournament's. */
export function PracticeRecordCard({ t, view, send }: { t: Dict; view: HostView; send: Send }) {
  return (
    <section className="card">
      <h2>{t.modePractice}</h2>
      <div className="record">
        <span className="muted small">{fmt(t.practiceRecord, { file: view.practice.record })}</span>
        <div className="row">
          <a className="btn sm" href={`/export/practice.csv?lang=${t.csvLang}`} download>{t.exportPractice}</a>
        </div>
        <button className="btn sm ghost" onClick={() => { if (confirm(t.confirmNewPractice)) send({ type: 'practiceNew' }); }}>{t.newPractice}</button>
      </div>
    </section>
  );
}

/** Whether practice goes up on the results screen, with or without names, and which part. */
export function PracticeDisplayCard({ t, view, send }: { t: Dict; view: HostView; send: Send }) {
  const d = view.practice.display;
  const set = (display: Partial<HostView['practice']['display']>) => send({ type: 'practiceDisplay', display });
  return (
    <section className="card">
      <h2>{t.pdCard}</h2>
      <label className="check-row">
        <input type="checkbox" checked={d.on} onChange={e => set({ on: e.target.checked })} />
        {t.pdOn}
      </label>
      {d.on && (
        <>
          <label className="check-row">
            <input type="checkbox" checked={d.anonymous} onChange={e => set({ anonymous: e.target.checked })} />
            {t.pdAnonymous}
          </label>
          <div className="seg">
            <button aria-pressed={d.showing === 'item'} onClick={() => set({ showing: 'item' })}>{t.pdItem}</button>
            <button aria-pressed={d.showing === 'summary'} onClick={() => set({ showing: 'summary' })}>{t.pdSummary}</button>
          </div>
          <span className="muted small">{t.pdNote}</span>
        </>
      )}
    </section>
  );
}

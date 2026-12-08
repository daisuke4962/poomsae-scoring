// The link to Court Flow, the tournament's HQ app: paste its staff link, see this court's poomsae
// categories there, read one in, and see whether every score has gone back.
import { useState } from 'react';
import { RECOGNIZED_POOMSAE, type ClientMessage, type CourtFlowItem, type CourtFlowView, type OrderMode } from '@poomsae-scoring/shared';
import { fmt, type Dict } from '../src/i18n';

type Send = (m: ClientMessage) => void;

export function CourtFlowCard({ t, cf, select, send }: { t: Dict; cf: CourtFlowView; select: (id: string) => void; send: Send }) {
  const [text, setText] = useState('');
  const [importing, setImporting] = useState<string | null>(null);

  if (!cf.link) {
    return (
      <section className="card">
        <h2>{t.cfCard}</h2>
        <p className="help">{t.cfIntro}</p>
        <form className="row" onSubmit={e => { e.preventDefault(); if (text.trim()) send({ type: 'cfLink', link: text, court: 0 }); }}>
          <input className="field grow" value={text} placeholder="http://192.168.…:8790/staff/?k=…&court=1" aria-label={t.cfLinkLabel}
            onChange={e => setText(e.target.value)} />
          <button className="btn primary" type="submit" disabled={!text.trim()}>{t.cfConnect}</button>
        </form>
      </section>
    );
  }

  const { link } = cf;
  const status = cf.status === 'ok' ? fmt(t.cfOk, { v: cf.version })
    : cf.status === 'connecting' ? t.cfConnecting
    : cf.status === 'forbidden' ? t.cfForbidden
    : cf.status === 'old' ? fmt(t.cfOld, { v: cf.version })
    : t.cfUnreachable;
  const why = cf.refused === 'notLocked' ? t.cfWhyNotLocked : cf.refused === 'entry' ? t.cfWhyEntry : cf.refused;

  return (
    <section className="card">
      <h2>{t.cfCard}</h2>
      <div className="row">
        <span className="grow"><span className={'dot' + (cf.status === 'ok' ? ' on' : '')} /> {status}</span>
        <button className="btn sm ghost" onClick={() => { if (confirm(t.cfConfirmDisconnect)) send({ type: 'cfLink', link: '', court: 0 }); }}>{t.cfDisconnect}</button>
      </div>
      <div className="muted small">{link.base}{cf.file && ` · ${fmt(t.cfFile, { file: cf.file })}`}</div>
      {cf.status !== 'ok' && cf.status !== 'connecting' && <Pending t={t} n={cf.pending} />}
      {cf.status === 'forbidden' && (
        <form className="row" onSubmit={e => { e.preventDefault(); if (text.trim()) { send({ type: 'cfLink', link: text, court: link.court }); setText(''); } }}>
          <input className="field grow" value={text} aria-label={t.cfLinkLabel} onChange={e => setText(e.target.value)} />
          <button className="btn primary" type="submit" disabled={!text.trim()}>{t.cfConnect}</button>
        </form>
      )}
      {cf.status === 'ok' && (
        <>
          <div className="row">
            {cf.days.length > 1 && (
              <label className="lbl">{t.cfDay}
                <select className="field" value={link.dayId} onChange={e => send({ type: 'cfWhere', court: link.court, dayId: e.target.value })}>
                  {cf.days.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
                </select>
              </label>
            )}
            <label className="lbl">{t.cfCourt}
              <select className="field" value={link.court} onChange={e => send({ type: 'cfWhere', court: Number(e.target.value), dayId: link.dayId })}>
                {Array.from({ length: Math.max(cf.courts, link.court + 1) }, (_, c) => <option key={c} value={c}>{fmt(t.cfCourtN, { n: c + 1 })}</option>)}
              </select>
            </label>
          </div>
          {cf.hqOnly && <div className="msg info">{t.cfHqOnly}</div>}
          {cf.refused && <div className="msg err">{fmt(t.cfRefused, { why: why ?? '' })}</div>}
          <Pending t={t} n={cf.pending} />
          <h3 className="small">{t.cfList}</h3>
          {cf.list.length === 0 ? <p className="muted small">{t.cfListNone}</p> : (
            <div className="list">
              {cf.list.map(it => (
                <div key={it.catId}>
                  <div className="row">
                    <span className="grow">
                      <b>{it.name}</b> <span className="muted small">{fmt(t.athleteCount, { n: it.count })}</span>
                      {!it.drawn ? <span className="muted small"> · {t.cfNotDrawn}</span>
                        : !it.locked && <span className="warn-text small"> · {t.cfNotLocked}</span>}
                      {it.categoryId && <span className="muted small"> · {t.cfImported}</span>}
                    </span>
                    {it.categoryId
                      ? <button className="btn sm" onClick={() => select(it.categoryId!)}>{t.cfOpen}</button>
                      : <button className="btn sm" disabled={!it.drawn || !it.count} aria-pressed={importing === it.catId}
                          onClick={() => setImporting(importing === it.catId ? null : it.catId)}>{t.cfImport}</button>}
                  </div>
                  {importing === it.catId && !it.categoryId && (
                    <ImportForm t={t} it={it} onClose={() => setImporting(null)}
                      onImport={(poomsae, order) => { send({ type: 'cfImport', catId: it.catId, poomsae, order }); setImporting(null); }} />
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** Whether every score has gone to Court Flow. */
function Pending({ t, n }: { t: Dict; n: number | null }) {
  if (n === null) return <div className="small muted">{t.cfPendingUnknown}</div>;
  return <div className="small">{n ? <span className="warn-text">{fmt(t.cfPending, { n })}</span> : <span className="muted">{t.cfAllSent}</span>}</div>;
}

/** Reading a category in: only its poomsae (and, with two, the order) are chosen here. */
function ImportForm({ t, it, onImport, onClose }: {
  t: Dict; it: CourtFlowItem; onImport: (poomsae: string[], order: OrderMode) => void; onClose: () => void;
}) {
  const [count, setCount] = useState(2);
  const [poomsae, setPoomsae] = useState(['', '']);
  const [order, setOrder] = useState<OrderMode | null>(null);
  const chosen = poomsae.slice(0, count).map(p => p.trim());
  const ok = chosen.every(Boolean) && (count === 1 || order);
  return (
    <form className="form" onSubmit={e => { e.preventDefault(); if (ok) onImport(chosen, order ?? 'byAthlete'); }}>
      <p className="help">{t.cfImportHelp}</p>
      <div className="lbl">{t.poomsaeCount}
        <div className="seg">
          {[1, 2].map(n => <button type="button" key={n} aria-pressed={count === n} onClick={() => setCount(n)}>{n}</button>)}
        </div>
      </div>
      <datalist id={`cf-poomsae-${it.catId}`}>{RECOGNIZED_POOMSAE.map(p => <option key={p} value={p} />)}</datalist>
      <div className="two">
        {Array.from({ length: count }, (_, i) => (
          <label key={i} className="lbl">{fmt(t.poomsaeN, { n: i + 1 })}
            <input className="field" list={`cf-poomsae-${it.catId}`} value={poomsae[i]} autoFocus={i === 0}
              onChange={e => setPoomsae(poomsae.map((p, k) => (k === i ? e.target.value : p)))} />
          </label>
        ))}
      </div>
      {count === 2 && (
        <div className="lbl">{t.order}
          <label className="check-row"><input type="radio" name={`cf-order-${it.catId}`} checked={order === 'byAthlete'} onChange={() => setOrder('byAthlete')} />{t.orderByAthlete}</label>
          <label className="check-row"><input type="radio" name={`cf-order-${it.catId}`} checked={order === 'byRound'} onChange={() => setOrder('byRound')} />{t.orderByRound}</label>
        </div>
      )}
      <div className="row">
        <button className="btn primary" type="submit" disabled={!ok}>{t.cfImport}</button>
        <button className="btn" type="button" onClick={onClose}>{t.close}</button>
      </div>
    </form>
  );
}

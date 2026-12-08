// The tournament's settings and its categories: athletes, poomsae, the performing order and the draw,
// calling an athlete, and each category's ranking with any re-performances.
import { useEffect, useState } from 'react';
import {
  RECOGNIZED_POOMSAE, parseAthletes, recorderTotal, videoOf,
  type CategoryView, type ClientMessage, type HostView, type OrderMode, type RankRow, type RecorderDeductions, type Settings,
  type SlotView,
} from '@poomsae-scoring/shared';
import { fmt, type Dict } from '../src/i18n';
import { partLabel, points, tenths } from '../src/format';
import { SheetTable, useSheetCells } from './SheetEditor';

type Send = (m: ClientMessage) => void;

// ---- settings ----

export function TournamentCard({ t, settings, record, busy, send }: { t: Dict; settings: Settings; record: string; busy: boolean; send: Send }) {
  const set = (s: Partial<Settings>) => send({ type: 'settings', settings: s });
  const [name, setName] = useState(settings.name);
  const [limit, setLimit] = useState(String(settings.timeLimit));
  useEffect(() => setName(settings.name), [settings.name]);
  useEffect(() => setLimit(String(settings.timeLimit)), [settings.timeLimit]);
  return (
    <section className="card">
      <h2>{t.tournamentCard}</h2>
      <label className="lbl">{t.tournamentName}
        <input className="field" value={name} onChange={e => setName(e.target.value)} onBlur={() => name !== settings.name && set({ name })} />
      </label>
      <div className="lbl">{t.combine}
        <div className="seg">
          <button aria-pressed={settings.combine === 'average'} onClick={() => set({ combine: 'average' })}>{t.combineAverage}</button>
          <button aria-pressed={settings.combine === 'sum'} onClick={() => set({ combine: 'sum' })}>{t.combineSum}</button>
        </div>
      </div>
      <div className="lbl">{t.threeJudge}
        <div className="seg">
          <button aria-pressed={settings.threeJudge === 'mean'} onClick={() => set({ threeJudge: 'mean' })}>{t.threeMean}</button>
          <button aria-pressed={settings.threeJudge === 'trimmed'} onClick={() => set({ threeJudge: 'trimmed' })}>{t.threeTrimmed}</button>
        </div>
      </div>
      <label className="lbl">{t.timeLimit}
        <input className="field" type="number" min={10} max={600} value={limit} onChange={e => setLimit(e.target.value)}
          onBlur={() => Number(limit) !== settings.timeLimit && set({ timeLimit: Number(limit) })} />
      </label>
      <div className="lbl">{t.playback}
        <div className="seg">
          <button disabled={busy} aria-pressed={settings.playback === 'host'} onClick={() => set({ playback: 'host' })}>{t.playbackHost}</button>
          <button disabled={busy} aria-pressed={settings.playback === 'self'} onClick={() => set({ playback: 'self' })}>{t.playbackSelf}</button>
        </div>
        <span className="small">{settings.live ? t.playbackLiveNote : settings.playback === 'host' ? t.playbackHostNote : t.playbackSelfNote}</span>
      </div>
      <div className="record">
        <span className="muted small">{fmt(t.recordFile, { file: record })}</span>
        <div className="row">
          <a className="btn sm" href={`/export/results.csv?lang=${t.csvLang}`} download>{t.exportResults}</a>
          <a className="btn sm" href={`/export/ranking.csv?lang=${t.csvLang}`} download>{t.exportRanking}</a>
        </div>
        <button className="btn sm ghost" disabled={busy}
          onClick={() => { if (confirm(t.confirmNew)) send({ type: 'newTournament' }); }}>{t.newTournament}</button>
      </div>
    </section>
  );
}

// ---- categories ----

export function CategoriesCard({ t, view, selected, select, send }: {
  t: Dict; view: HostView; selected: CategoryView | null; select: (id: string) => void; send: Send;
}) {
  const [editing, setEditing] = useState<CategoryView | 'new' | null>(null);
  const [tab, setTab] = useState<'order' | 'ranking' | 'videos'>('order');

  return (
    <section className="card">
      <h2>{t.categoriesCard}</h2>
      <div className="tabs">
        {view.categories.map(c => (
          <button key={c.id} className="chip" aria-pressed={!editing && selected?.id === c.id} onClick={() => { setEditing(null); select(c.id); }}>
            {c.name}
          </button>
        ))}
        <button className="chip add" aria-pressed={editing === 'new'} onClick={() => setEditing('new')}>{t.addCategory}</button>
      </div>

      {editing ? (
        <CategoryForm t={t} initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSave={category => {
            send({ type: 'saveCategory', id: editing === 'new' ? null : editing.id, category });
            setEditing(null);
          }} />
      ) : selected && (
        <>
          <div className="cat-head">
            <div className="grow">
              <b>{selected.name}</b>
              <div className="muted small">
                {selected.poomsae.join(' / ')} · {fmt(t.athleteCount, { n: selected.athletes.length })}
                {selected.poomsae.length > 1 && ` · ${selected.order === 'byRound' ? t.orderByRound : t.orderByAthlete}`}
              </div>
            </div>
            <button className="btn sm" disabled={selected.started} onClick={() => setEditing(selected)}>{t.edit}</button>
            <button className="btn sm" disabled={selected.started || selected.athletes.length < 2 || !!selected.cf}
              onClick={() => { if (confirm(fmt(t.confirmDraw, { name: selected.name }))) send({ type: 'draw', categoryId: selected.id }); }}>{t.draw}</button>
            <button className="btn sm" onClick={() => {
              const name = prompt(t.categoryName, selected.name);
              if (name && name.trim()) send({ type: 'renameCategory', id: selected.id, name });
            }}>{t.rename}</button>
            <button className="btn sm" disabled={view.performance?.categoryId === selected.id && view.performance.phase !== 'done'}
              onClick={() => { if (confirm(fmt(t.confirmDelete, { name: selected.name }))) send({ type: 'deleteCategory', id: selected.id }); }}>{t.remove}</button>
          </div>
          {selected.started && <p className="muted small">{t.startedNote}</p>}
          {selected.cf && <p className="muted small">{t.cfTag}</p>}
          {selected.cfChanged && (selected.started
            ? <div className="msg info">{t.cfChangedAfter}</div>
            : (
              <div className="msg info row">
                <span className="grow">{t.cfChangedBefore}</span>
                <button className="btn sm" onClick={() => send({ type: 'cfReload', categoryId: selected.id })}>{t.cfReload}</button>
              </div>
            ))}
          <div className="seg">
            <button aria-pressed={tab === 'order'} onClick={() => setTab('order')}>{t.orderTab}</button>
            <button aria-pressed={tab === 'ranking'} onClick={() => setTab('ranking')}>{t.rankingTab}</button>
            <button aria-pressed={tab === 'videos'} onClick={() => setTab('videos')}>{t.videosTab}</button>
          </div>
          {tab === 'order' ? <OrderList t={t} view={view} c={selected} send={send} />
            : tab === 'ranking' ? <Ranking t={t} view={view} c={selected} send={send} />
            : <Videos key={selected.id} t={t} c={selected} send={send} />}
        </>
      )}
    </section>
  );
}

function CategoryForm({ t, initial, onSave, onClose }: {
  t: Dict; initial: CategoryView | null; onClose: () => void;
  onSave: (c: { name: string; poomsae: string[]; order: OrderMode; athletes: { name: string; affiliation: string }[] }) => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [count, setCount] = useState(initial?.poomsae.length ?? 2);
  const [poomsae, setPoomsae] = useState<string[]>(initial ? [...initial.poomsae, ''].slice(0, 2) : ['', '']);
  // The order is chosen for each event (the requirements leave no default), so a new category asks.
  const [order, setOrder] = useState<OrderMode | null>(initial?.order ?? null);
  const [text, setText] = useState(initial ? initial.athletes.map(a => (a.affiliation ? `${a.name}, ${a.affiliation}` : a.name)).join('\n') : '');
  const athletes = parseAthletes(text);
  const chosen = poomsae.slice(0, count).map(p => p.trim());
  const ok = name.trim() && chosen.every(Boolean) && (count === 1 || order);

  return (
    <form className="form" onSubmit={e => {
      e.preventDefault();
      if (ok) onSave({ name, poomsae: chosen, order: order ?? 'byAthlete', athletes });
    }}>
      <label className="lbl">{t.categoryName}
        <input className="field" value={name} placeholder={t.categoryNameHint} onChange={e => setName(e.target.value)} autoFocus />
      </label>
      <div className="lbl">{t.poomsaeCount}
        <div className="seg">
          {[1, 2].map(n => <button type="button" key={n} aria-pressed={count === n} onClick={() => setCount(n)}>{n}</button>)}
        </div>
      </div>
      <datalist id="poomsae-list">{RECOGNIZED_POOMSAE.map(p => <option key={p} value={p} />)}</datalist>
      <div className="two">
        {Array.from({ length: count }, (_, i) => (
          <label key={i} className="lbl">{fmt(t.poomsaeN, { n: i + 1 })}
            <input className="field" list="poomsae-list" value={poomsae[i]}
              onChange={e => setPoomsae(poomsae.map((p, k) => (k === i ? e.target.value : p)))} />
          </label>
        ))}
      </div>
      {count === 2 && (
        <div className="lbl">{t.order}
          <label className="check-row"><input type="radio" name="order" checked={order === 'byAthlete'} onChange={() => setOrder('byAthlete')} />{t.orderByAthlete}</label>
          <label className="check-row"><input type="radio" name="order" checked={order === 'byRound'} onChange={() => setOrder('byRound')} />{t.orderByRound}</label>
        </div>
      )}
      <label className="lbl">{t.athletes} · {fmt(t.athleteCount, { n: athletes.length })}
        <textarea className="field area" rows={8} value={text} readOnly={!!initial?.cf} onChange={e => setText(e.target.value)} />
        <span className="small">{initial?.cf ? t.cfAthletesFixed : t.athletesHint}</span>
      </label>
      <div className="row">
        <button className="btn primary" type="submit" disabled={!ok}>{t.save}</button>
        <button className="btn" type="button" onClick={onClose}>{t.close}</button>
      </div>
    </form>
  );
}

function OrderList({ t, view, c, send }: { t: Dict; view: HostView; c: CategoryView; send: Send }) {
  const [open, setOpen] = useState<string | null>(null);
  const busy = !!view.performance && view.performance.phase !== 'done';
  const panelFull = view.panel.seats.every(s => s.judgeId);
  const editing = c.slots.find(s => s.key === open && s.detail);
  return (
    <>
    <table className="scores">
      <tbody>
        {c.slots.map((s, i) => {
          const label = partLabel(t, { index: s.index, poomsaeCount: c.poomsae.length });
          const corrected = (s.detail?.revisions.length ?? 0) > 1;
          return (
              <tr key={s.key} className={s.state + (open === s.key ? ' editing' : '')}>
                <td className="muted num">{i + 1}</td>
                <td>{s.athlete}{s.affiliation && <span className="muted small"> · {s.affiliation}</span>}</td>
                <td className="small">{s.poomsae}{label && <span className="muted"> · {label}</span>}{c.videos?.[s.key] && <span className="muted" title="YouTube"> ▶</span>}</td>
                <td className="num nowrap">
                  {s.state === 'done' && s.final && (
                    <>
                      <b>{points(s.final)}</b>
                      {corrected && <span className="warn-text small"> *</span>}
                      <button className="btn sm ghost inline" aria-pressed={open === s.key}
                        onClick={() => setOpen(open === s.key ? null : s.key)}>{t.correct}</button>
                    </>
                  )}
                  {s.state === 'current' && <span className="warn-text">{t.stateCurrent}</span>}
                  {s.state === 'waiting' && (
                    <button className="btn sm" disabled={busy || !panelFull} onClick={() => send({ type: 'call', categoryId: c.id, slot: s.key })}>{t.call}</button>
                  )}
                </td>
              </tr>
          );
        })}
      </tbody>
    </table>
    {/* Below the list rather than inside it, so the wide sheet table never widens the card. */}
    {editing && <Correction key={editing.key} t={t} c={c} s={editing} send={send} close={() => setOpen(null)} />}
    </>
  );
}

/** Correcting a scored performance: every seat's sheet and the recorder. Each save is a new revision. */
function Correction({ t, c, s, send, close }: { t: Dict; c: CategoryView; s: SlotView; send: Send; close: () => void }) {
  const detail = s.detail!;
  const rows = detail.seats.map(x => ({ seat: x.seat, judgeName: x.judgeName + (x.byHost ? ` · ${t.byHost}` : ''), sheet: x.sheet }));
  const { cells, set, sheets, valid } = useSheetCells(rows);
  const [rec, setRec] = useState<RecorderDeductions>(detail.recorder);
  const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return (
    <form className="form correction" onSubmit={e => {
      e.preventDefault();
      if (!valid) return;
      send({ type: 'correct', categoryId: c.id, slot: s.key, sheets, recorder: rec });
      close();
    }}>
      <b>{fmt(t.correctTitle, { athlete: s.athlete, poomsae: s.poomsae })}</b>
      <SheetTable t={t} rows={rows} cells={cells} set={set} />
      <div className="recorder">
        <span className="muted small">{t.recorder}</span>
        <label className="check-row">
          <input type="checkbox" checked={rec.time} onChange={e => setRec({ ...rec, time: e.target.checked })} />{t.timeDeduction}
        </label>
        <span className="check-row">
          {t.boundary}
          <button type="button" className="btn sm" disabled={rec.boundary === 0} onClick={() => setRec({ ...rec, boundary: rec.boundary - 1 })}>−</button>
          <b className="num">{rec.boundary}</b>
          <button type="button" className="btn sm" onClick={() => setRec({ ...rec, boundary: rec.boundary + 1 })}>+</button>
        </span>
        <b className={recorderTotal(rec) ? 'warn-text' : 'muted'}>−{tenths(recorderTotal(rec))}</b>
      </div>
      {!valid && <p className="muted small">{t.sheetRule}</p>}
      <div className="row">
        <button className="btn primary" type="submit" disabled={!valid}>{t.save}</button>
        <button className="btn" type="button" onClick={close}>{t.close}</button>
        <span className="spacer" />
        <button className="btn sm ghost" type="button" onClick={() => {
          if (confirm(fmt(t.confirmVoid, { athlete: s.athlete, poomsae: s.poomsae }))) { send({ type: 'void', categoryId: c.id, slot: s.key }); close(); }
        }}>{t.voidScore}</button>
      </div>
      <div className="small muted">
        {t.history} {detail.revisions.map((r, i) => (
          <span key={i}>{i > 0 && ' → '}{time(r.at)} {r.change === 'scored' ? t.changeScored : t.changeCorrected} {points(r.final)}</span>
        ))}
      </div>
    </form>
  );
}

/** Online: each performance's YouTube link. Pasted one by one, or many at once in performing order. */
function Videos({ t, c, send }: { t: Dict; c: CategoryView; send: Send }) {
  const stored = c.videos ?? {};
  const [links, setLinks] = useState<Record<string, string>>(() => ({ ...stored }));
  const [paste, setPaste] = useState('');
  const storedKey = JSON.stringify(stored);
  useEffect(() => setLinks({ ...stored }), [storedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const bad = (v: string | undefined) => !!v?.trim() && !videoOf(v);
  const dirty = c.slots.some(s => (links[s.key] ?? '').trim() !== (stored[s.key] ?? ''));
  const anyBad = c.slots.some(s => bad(links[s.key]));
  const fill = () => {
    const lines = paste.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const next = { ...links };
    c.slots.forEach((s, i) => { if (lines[i] !== undefined) next[s.key] = lines[i]; });
    setLinks(next);
    setPaste('');
  };
  return (
    <form className="form" onSubmit={e => {
      e.preventDefault();
      if (anyBad) return;
      send({ type: 'setVideos', categoryId: c.id, videos: Object.fromEntries(c.slots.map(s => [s.key, (links[s.key] ?? '').trim()])) });
    }}>
      <p className="muted small">{t.videosHelp}</p>
      <div className="table-wrap">
        <table className="scores videos">
          <tbody>
            {c.slots.map((s, i) => {
              const label = partLabel(t, { index: s.index, poomsaeCount: c.poomsae.length });
              const v = links[s.key] ?? '';
              return (
                <tr key={s.key} className={s.state}>
                  <td className="muted num">{i + 1}</td>
                  <td className="small">{s.athlete}<div className="muted">{s.poomsae}{label && ` · ${label}`}</div></td>
                  <td className="grow-cell">
                    <input className={'field link' + (bad(v) ? ' bad' : '')} value={v} placeholder="https://youtu.be/…" inputMode="url"
                      onChange={e => setLinks({ ...links, [s.key]: e.target.value })} />
                    {bad(v) && <div className="warn-text small">{t.badLink}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button className="btn primary" type="submit" disabled={!dirty || anyBad}>{t.videoSave}</button>
      </div>
      <label className="lbl">{t.videosPaste}
        <textarea className="field area" rows={4} value={paste} onChange={e => setPaste(e.target.value)} />
      </label>
      <div className="row"><button className="btn" type="button" disabled={!paste.trim()} onClick={fill}>{t.videosFill}</button></div>
    </form>
  );
}

function Ranking({ t, view, c, send }: { t: Dict; view: HostView; c: CategoryView; send: Send }) {
  const onDisplay = view.showing.kind === 'ranking' && view.showing.categoryId === c.id;
  const reason = (r: RankRow) => r.decidedBy === 'presentation' ? t.byPresentation : r.decidedBy === 'allJudges' ? t.byAllJudges
    : r.decidedBy === 'rerun' ? t.byRerun : '';

  // Groups still level on every count, not yet set to re-perform.
  const inRerun = new Set(c.reruns.flatMap(r => r.athleteIds));
  const groups = new Map<number, RankRow[]>();
  for (const r of c.ranking) if (r.tied && r.place !== null) groups.set(r.place, [...(groups.get(r.place) ?? []), r]);
  const open = [...groups.values()].filter(g => g.some(r => !inRerun.has(r.athleteId)));
  const nameOf = (id: string) => c.athletes.find(a => a.id === id)?.name ?? '?';

  return (
    <>
      <div className="row">
        {onDisplay
          ? <><span className="chip on">{t.showingRanking}</span>
            <button className="btn sm" onClick={() => send({ type: 'show', showing: { kind: 'performance' } })}>{t.showPerformance}</button></>
          : <button className="btn sm" onClick={() => send({ type: 'show', showing: { kind: 'ranking', categoryId: c.id } })}>{t.showRanking}</button>}
      </div>
      <table className="scores">
        <thead>
          <tr>
            <th>{t.place}</th><th>{t.athlete}</th>
            {c.poomsae.map((p, i) => <th key={i} className="num">{c.poomsae.length > 1 ? fmt(t.nthPoomsae, { n: i + 1 }) : p}</th>)}
            <th className="num">{t.total}</th><th />
          </tr>
        </thead>
        <tbody>
          {c.ranking.map(r => (
            <tr key={r.athleteId} className={r.place === null ? 'waiting' : ''}>
              <td><b>{r.place ?? '—'}</b></td>
              <td>{r.name}{r.affiliation && <span className="muted small"> · {r.affiliation}</span>}</td>
              {r.perPoomsae.map((f, i) => <td key={i} className="num">{f ? points(f) : '—'}</td>)}
              <td className="num"><b>{r.final ? points(r.final) : '—'}</b></td>
              <td className="small">
                {r.tied ? <span className="warn-text">{t.tied}</span> : <span className="muted">{reason(r)}</span>}
                {r.rerunFinal && <span className="muted"> ({t.rerun} {points(r.rerunFinal)})</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {c.reruns.map((r, i) => (
        <div key={i} className="row small">
          <span>{fmt(t.rerunFor, { names: r.athleteIds.map(nameOf).join(t.listSep), poomsae: r.poomsae })}</span>
          {/* Once one of them has been called, the re-performance stays. */}
          {r.athleteIds.every(id => c.slots.find(s => s.key === `${id}:r`)?.state === 'waiting') && (
            <button className="btn sm ghost" onClick={() => send({ type: 'deleteRerun', categoryId: c.id, index: i })}>{t.remove}</button>
          )}
        </div>
      ))}
      {open.map(g => <RerunForm key={g[0].place} t={t} names={g.map(r => r.name)}
        onAdd={poomsae => send({ type: 'addRerun', categoryId: c.id, athleteIds: g.map(r => r.athleteId), poomsae })} />)}
    </>
  );
}

function RerunForm({ t, names, onAdd }: { t: Dict; names: string[]; onAdd: (poomsae: string) => void }) {
  const [poomsae, setPoomsae] = useState('');
  return (
    <form className="rerun" onSubmit={e => { e.preventDefault(); if (poomsae.trim()) onAdd(poomsae.trim()); }}>
      <p className="msg info"><b>{names.join(t.listSep)}</b> — {t.tiedNote}</p>
      <div className="row">
        <input className="field grow" list="rerun-list" placeholder={t.poomsae} value={poomsae} onChange={e => setPoomsae(e.target.value)} />
        <datalist id="rerun-list">{RECOGNIZED_POOMSAE.map(p => <option key={p} value={p} />)}</datalist>
        <button className="btn" type="submit" disabled={!poomsae.trim()}>{t.addRerun}</button>
      </div>
    </form>
  );
}

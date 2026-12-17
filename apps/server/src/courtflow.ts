// The link to Court Flow: registers this PC with a staff link from Court Flow (one device per link; Court
// Flow decides the court), then reads its record every few seconds and sends the scores of the categories
// read in from it. Nothing waits in a queue: on every round the
// scores Court Flow should have are compared with what it has, and what differs is sent. So a score
// made while Court Flow was out of reach goes as soon as it answers again, and a correction goes too.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  cfCourtList, cfCourts, cfDayLabel, cfToday, cfToSend, cfVersionOk, cfWanted,
  type CfReply, type CfState, type Category, type CourtFlowStatus, type CourtFlowView, type RankRow,
} from '@poomsae-scoring/shared';

/** token: the invitation and this PC's secret ("<invitation>.<64 hex>"), sent as a bearer token; Court Flow
 *  keeps only its hash. paired: Court Flow has registered it. court: the one Court Flow gave (from 0). */
export interface CfConfig { base: string; token: string; paired: boolean; court: number; dayId: string }

const POLL_MS = 3000;
const TIMEOUT_MS = 2500;

const localDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export class CourtFlowLink {
  private file: string;
  config: CfConfig | null = null;
  status: CourtFlowStatus = 'off';
  cf: CfState | null = null;
  private version = '';
  private cfFile = '';
  /** Court Flow's clock (seconds from midnight) when last read, and this PC's then. */
  private clock = { cf: 0, at: 0 };
  private refused: string | null = null;
  private pending = 0;
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private again = false;
  private shown = '';

  constructor(dataDir: string, private categories: () => Category[], private ranking: (c: Category) => RankRow[], private changed: () => void) {
    this.file = join(dataDir, 'courtflow.json');
    try {
      const c = JSON.parse(readFileSync(this.file, 'utf8')) as CfConfig;
      // A link saved by 0.4.0 (with a shared key) does not work with Court Flow 0.5.0: it is dropped.
      if (typeof c.base === 'string' && typeof c.token === 'string') {
        this.config = { base: c.base, token: c.token, paired: !!c.paired, court: Number(c.court) || 0, dayId: String(c.dayId ?? '') };
      }
    } catch { /* not linked */ }
    if (this.config) this.start();
  }

  private save() {
    try { writeFileSync(this.file, JSON.stringify(this.config)); } catch (e) { console.error('Court Flow link: could not save', e); }
  }

  link(base: string, invite: string) {
    this.config = { base, token: `${invite}.${randomBytes(32).toString('hex')}`, paired: false, court: 0, dayId: '' };
    this.cf = null; this.version = ''; this.refused = null; this.pending = 0;
    this.save();
    console.log(`Court Flow linked: ${base}`);
    this.start();
  }

  unlink() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.config = null; this.cf = null; this.status = 'off'; this.refused = null; this.pending = 0;
    this.save();
    console.log('Court Flow unlinked');
  }

  /** The day to show. The court is Court Flow's to say. */
  where(dayId: string) {
    if (!this.config) return;
    this.config = { ...this.config, dayId };
    this.save();
  }

  private start() {
    this.status = 'connecting';
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this.soon(), POLL_MS);
    this.soon();
  }

  /** A round now (or right after the one under way): read, then send what differs. */
  soon() {
    if (!this.config) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    void this.round().finally(() => {
      this.busy = false;
      const shown = JSON.stringify(this.view());
      if (shown !== this.shown) { this.shown = shown; this.changed(); }
      if (this.again) { this.again = false; this.soon(); }
    });
  }

  private async call(path: string, body?: unknown): Promise<{ status: number; json: unknown } | null> {
    const c = this.config!;
    try {
      const res = await fetch(`${c.base}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { authorization: `Bearer ${c.token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return { status: res.status, json: await res.json().catch(() => null) };
    } catch {
      return null;
    }
  }

  private take(r: CfReply) {
    this.cf = r.state;
    this.version = r.app;
    this.cfFile = r.file;
    this.clock = { cf: r.now, at: Date.now() };
    const c = this.config;
    if (c && r.role?.kind === 'court' && r.role.court !== c.court) { this.config = { ...c, court: r.role.court }; this.save(); }
  }

  private async round() {
    const c = this.config!;
    // The first time, the link is registered (Court Flow binds it to this PC's secret); after that, read.
    const got = c.paired ? await this.call('/api/staff/state') : await this.call('/api/staff/pair', {});
    if (this.config?.token !== c.token) return;    // unlinked or linked elsewhere meanwhile
    const r = got?.json as CfReply | null;
    if (got?.status === 200 && r?.state?.categories) {
      if (!c.paired) { this.config = { ...this.config, paired: true }; this.save(); console.log('Court Flow: this PC is registered'); }
      this.take(r);
      this.status = !cfVersionOk(r.app) || !r.role ? 'old' : r.role.kind !== 'court' ? 'notCourt' : 'ok';
    } else if (got && (got.status === 403 || got.status === 404)) {
      this.status = c.paired ? 'forbidden' : 'taken';
    } else {
      this.status = 'unreachable';
    }
    if (this.status === 'ok') await this.send();
    else this.pending = this.todo().length;        // against what Court Flow had when last read
  }

  /** The scores Court Flow lacks or holds differently, as far as its last reading shows. */
  private todo(): { catId: string; entryId: string; score: number; tb?: number }[] {
    const cf = this.cf;
    if (!cf) return [];
    const out: { catId: string; entryId: string; score: number; tb?: number }[] = [];
    for (const cat of this.categories()) {
      if (!cat.cf || !cf.categories.some(x => x.id === cat.cf!.catId)) continue;
      for (const s of cfToSend(cfWanted(cat, this.ranking(cat)), cf.scores[cat.cf.catId])) out.push({ catId: cat.cf.catId, ...s });
    }
    return out;
  }

  /** Court Flow's time now, as it stamps results (seconds from midnight). */
  private cfNow() {
    return Math.floor(this.clock.cf + (Date.now() - this.clock.at) / 1000) % 86400;
  }

  // The count shown is set once, when the round ends: a host view built in the middle of a round would
  // otherwise show a count that the round's end sees no change from, so it would never be pushed again.
  private async send() {
    const todo = this.todo();
    let left = todo.length;
    try {
      if (!todo.length) { this.refused = null; return; }
      if (this.cf!.settings.resultEntry === 'hq') return;
      for (const s of todo) {
        const action = { t: 'score', categoryId: s.catId, entryId: s.entryId, score: s.score, at: this.cfNow(), ...(s.tb !== undefined ? { tb: s.tb } : {}) };
        const got = await this.call('/api/staff/act', { action });
        if (!got) { this.status = 'unreachable'; return; }
        const j = got.json as (CfReply & { error?: string; refusal?: { code: string; detail?: string[] }; reply?: CfReply }) | null;
        if (got.status !== 200) {
          // notLocked: the draw is not locked at HQ yet; hqOnly: results are HQ's; entry: the athlete moved;
          // wrongRole: the category is no longer on this court at HQ.
          this.refused = j?.refusal?.detail?.[0] ?? j?.error ?? String(got.status);
          if (got.status === 403 && j?.error === 'forbidden') this.status = 'forbidden';
          if (j?.reply?.state) this.take(j.reply);
          return;
        }
        if (j?.state) this.take(j);
        left--;
        console.log(`  Court Flow: ${s.entryId} ${s.score}${s.tb !== undefined ? ` (tie place ${s.tb})` : ''}`);
      }
      this.refused = null;
    } finally {
      this.pending = left;
    }
  }

  /** The day used: the one chosen, else today's, else Court Flow's first. */
  dayId(): string {
    const cf = this.cf;
    if (!cf) return this.config?.dayId ?? '';
    const chosen = this.config?.dayId;
    return chosen && cf.days.some(d => d.id === chosen) ? chosen : cfToday(cf, localDate());
  }

  view(): CourtFlowView {
    const c = this.config, cf = this.cf;
    const dayId = this.dayId();
    const mine = new Map(this.categories().filter(x => x.cf).map(x => [x.cf!.catId, x.id]));
    return {
      link: c && { base: c.base, court: c.court, dayId },
      status: this.status,
      version: this.version,
      file: this.cfFile,
      hqOnly: cf?.settings.resultEntry === 'hq',
      days: cf ? cf.days.map(d => ({ id: d.id, label: cfDayLabel(cf, d.id) })) : [],
      courts: cf ? cfCourts(cf, dayId) : 0,
      list: cf && c ? cfCourtList(cf, dayId, c.court).map(x => ({
        catId: x.catId, name: x.name, count: x.athletes.length, drawn: x.drawn, locked: x.locked, categoryId: mine.get(x.catId) ?? null,
      })) : [],
      pending: cf ? this.pending : null,
      refused: this.refused,
    };
  }
}

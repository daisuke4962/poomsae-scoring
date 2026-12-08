// The link to Court Flow: reads its record every few seconds with the staff link (address and key), and
// sends the scores of the categories read in from it. Nothing waits in a queue: on every round the
// scores Court Flow should have are compared with what it has, and what differs is sent. So a score
// made while Court Flow was out of reach goes as soon as it answers again, and a correction goes too.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  cfCourtList, cfCourts, cfDayLabel, cfToday, cfToSend, cfVersionOk, cfWanted,
  type CfReply, type CfState, type Category, type CourtFlowStatus, type CourtFlowView, type RankRow,
} from '@poomsae-scoring/shared';

export interface CfConfig { base: string; key: string; court: number; dayId: string }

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
      if (typeof c.base === 'string' && typeof c.key === 'string') this.config = { base: c.base, key: c.key, court: Number(c.court) || 0, dayId: String(c.dayId ?? '') };
    } catch { /* not linked */ }
    if (this.config) this.start();
  }

  private save() {
    try { writeFileSync(this.file, JSON.stringify(this.config)); } catch (e) { console.error('Court Flow link: could not save', e); }
  }

  link(base: string, key: string, court: number) {
    this.config = { base, key, court: Math.max(0, court), dayId: '' };
    this.cf = null; this.version = ''; this.refused = null; this.pending = 0;
    this.save();
    console.log(`Court Flow linked: ${base}, court ${court + 1}`);
    this.start();
  }

  unlink() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.config = null; this.cf = null; this.status = 'off'; this.refused = null; this.pending = 0;
    this.save();
    console.log('Court Flow unlinked');
  }

  where(court: number, dayId: string) {
    if (!this.config) return;
    this.config = { ...this.config, court: Math.max(0, Math.min(40, Math.floor(court) || 0)), dayId };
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
        headers: body === undefined ? undefined : { 'content-type': 'application/json' },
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
  }

  private async round() {
    const c = this.config!;
    const got = await this.call(`/api/staff/state?k=${encodeURIComponent(c.key)}`);
    if (this.config !== c) return;                 // unlinked or linked elsewhere meanwhile
    const r = got?.json as CfReply | null;
    if (got?.status === 200 && r?.state?.categories) {
      this.take(r);
      this.status = cfVersionOk(r.app) ? 'ok' : 'old';
    } else {
      this.status = got && (got.status === 403 || got.status === 404) ? 'forbidden' : 'unreachable';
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

  private async send() {
    const todo = this.todo();
    this.pending = todo.length;
    if (!todo.length) { this.refused = null; return; }
    if (this.cf!.settings.resultEntry === 'hq') return;
    for (const s of todo) {
      const action = { t: 'score', categoryId: s.catId, entryId: s.entryId, score: s.score, at: this.cfNow(), ...(s.tb !== undefined ? { tb: s.tb } : {}) };
      const got = await this.call('/api/staff/act', { k: this.config!.key, action });
      if (!got) { this.status = 'unreachable'; return; }
      const j = got.json as (CfReply & { error?: string; refusal?: { code: string; detail?: string[] }; reply?: CfReply }) | null;
      if (got.status !== 200) {
        // notLocked: the draw is not locked at HQ yet; hqOnly: results are HQ's; entry: the athlete moved.
        this.refused = j?.refusal?.detail?.[0] ?? j?.error ?? String(got.status);
        if (got.status === 403 && j?.error === 'forbidden') this.status = 'forbidden';
        if (j?.reply?.state) this.take(j.reply);
        return;
      }
      if (j?.state) this.take(j);
      this.pending--;
      console.log(`  Court Flow: ${s.entryId} ${s.score}${s.tb !== undefined ? ` (tie place ${s.tb})` : ''}`);
    }
    this.refused = null;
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

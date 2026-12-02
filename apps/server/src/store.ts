// The record on disk: one JSON Lines file per tournament (and one per practice), only ever appended to. Every change the
// host makes and every scored performance is a line, so the file is at once the history of
// corrections, what a restart replays to carry on where it stopped, and what the CSV is made from.
//
// A correction is a new line for the same performance with the next revision number; the last one
// counts and the earlier ones stay as the history. Nothing on a line is ever rewritten.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import type {
  Category, Frac, JudgeStatus, PanelMethod, PanelSize, Performance, RecorderDeductions, Seat, Settings, Sheet,
} from '@poomsae-scoring/shared';

export interface SavedSeat { seat: Seat; judgeId: string; judgeName: string; sheet: Sheet; byHost: boolean }

export type Entry =
  | { t: 'tournament'; session: string }
  | { t: 'settings'; settings: Settings }
  | { t: 'category'; category: Category }
  | { t: 'categoryDeleted'; id: string }
  | { t: 'judge'; id: string; keyHash: string; name: string; affiliation: string; status: JudgeStatus }
  | { t: 'panel'; size: PanelSize; judgeIds: (string | null)[] }
  | {
    t: 'result'; rev: number; change: 'scored' | 'corrected';
    performance: Performance; method: PanelMethod; seats: SavedSeat[]; recorder: RecorderDeductions;
    startedAt: number | null; endedAt: number | null;
  }
  | { t: 'void'; categoryId: string; slot: string };

export type Line = Entry & { at: string };

/** A practice's record: the performances scored, what each person sent, and the official scores. */
export type PracticeEntry =
  | { t: 'item'; id: string; athlete: string; poomsae: string }
  | { t: 'psheet'; itemId: string; judgeId: string; judgeName: string; sheet: Sheet; late: boolean }
  | { t: 'close'; itemId: string }
  | { t: 'official'; itemId: string; accuracy: Frac; presentation: Frac };

export type Kind = 'tournament' | 'practice';

export class Store<E extends { t: string } = Entry> {
  readonly dir: string;
  file: string;

  constructor(dataDir: string, private kind: Kind = 'tournament') {
    this.dir = join(dataDir, kind === 'tournament' ? 'tournaments' : 'practice');
    mkdirSync(this.dir, { recursive: true });
    this.file = this.latest() ?? this.fresh();
  }

  get name() { return basename(this.file); }

  /** The newest tournament file. Names carry the time they were started, so they sort by it. */
  private latest(): string | null {
    const re = new RegExp(`^${this.kind}-\\d{8}-\\d{6}\\.jsonl$`);
    const files = readdirSync(this.dir).filter(f => re.test(f)).sort();
    return files.length ? join(this.dir, files[files.length - 1]) : null;
  }

  private fresh(): string {
    const p = (n: number) => String(n).padStart(2, '0');
    // Two new tournaments within a second: the next free second's name, so the names still sort by time.
    for (let t = Date.now(); ; t += 1000) {
      const d = new Date(t);
      const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
      const file = join(this.dir, `${this.kind}-${stamp}.jsonl`);
      if (!existsSync(file)) return file;
    }
  }

  /** Every line written so far. A line cut short by a crash is skipped rather than stopping the replay. */
  read(): (E & { at: string })[] {
    if (!existsSync(this.file)) return [];
    const out: (E & { at: string })[] = [];
    for (const raw of readFileSync(this.file, 'utf8').split('\n')) {
      if (!raw.trim()) continue;
      try { out.push(JSON.parse(raw)); } catch { console.warn('record: skipped a damaged line'); }
    }
    return out;
  }

  append(e: E) {
    appendFileSync(this.file, JSON.stringify({ at: new Date().toISOString(), ...e }) + '\n');
  }

  /** Starts a new file; the old one stays as it is. */
  startNew() {
    this.file = this.fresh();
  }
}

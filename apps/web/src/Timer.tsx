import { useEffect, useState } from 'react';
import type { Timing } from '@poomsae-scoring/shared';
import type { Dict } from './i18n';
import { clock } from './format';

/** Counts from Shi-jak until Ba-ro. The host PC's clock is shared by its screens, so this needs no sync. */
export function Timer({ t, timing, big }: { t: Dict; timing: Timing; big?: boolean }) {
  const [now, setNow] = useState(Date.now());
  const running = timing.startedAt !== null && timing.endedAt === null;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [running]);
  if (timing.startedAt === null) return null;
  const ms = (timing.endedAt ?? now) - timing.startedAt;
  const over = ms > timing.limit * 1000;
  return (
    <div className={(big ? 'display-timer' : 'timer') + (over ? ' over' : '')}>
      {clock(ms)}<span className="limit"> / {clock(timing.limit * 1000)}</span>
      {over && !big && <div className="small">{t.timeOver}</div>}
    </div>
  );
}

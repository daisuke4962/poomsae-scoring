// Test helper: stands in for several judges' phones, so the host screen can be tried from one PC
// (browser tabs share their storage, so every tab would be the same phone).
//
//   node apps/server/sim-judges.mjs <session> <count> [port]
//
// Each simulated judge joins, says ready when an athlete is called, and sends a plausible score a
// moment after Shi-jak. Stop it with Ctrl+C.
import WebSocket from 'ws';

const [session, countArg, portArg] = process.argv.slice(2);
const count = Number(countArg || 4), port = Number(portArg || 8788);
if (!session) { console.error('usage: node apps/server/sim-judges.mjs <session> <count> [port]'); process.exit(1); }
const PROTOCOL = 6;
// SIM_SAME=1 gives every performance the same scores, so athletes tie (to try the tie-break).
const SAME = process.env.SIM_SAME === '1';
// SIM_DELAY=<ms> waits that long after Shi-jak before sending, as a judge watching the performance would.
const DELAY = Number(process.env.SIM_DELAY || 0);
// SIM_SILENT=<n> makes judge n say ready but never send, as a failed phone would (to try typing in a score).
const SILENT = Number(process.env.SIM_SILENT || 0);

for (let n = 1; n <= count; n++) {
  const key = `sim${String(n).padStart(2, '0')}`.padEnd(32, '0');
  const name = `Sim ${n}`;
  const done = new Set();
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', role: 'judge', protocol: PROTOCOL, session, key, name, affiliation: `Club ${n}` })));
  ws.on('message', raw => {
    const msg = JSON.parse(String(raw));
    if (msg.type === 'error') console.log(`${name}: error ${msg.code}`);
    if (msg.type !== 'judge') return;
    const v = msg.view, p = v.performance;
    // Practice: score the open performance like anyone else (no seat, no ready, no Shi-jak).
    const it = v.practice?.item;
    if (it && it.state === 'open' && !v.practice.sent && !done.has(it.id) && n !== SILENT) {
      done.add(it.id);
      const accuracy = 25 + ((n * 3) % 9), item = 14 + (n % 5);
      setTimeout(() => ws.send(JSON.stringify({
        type: 'practiceSubmit', id: `${it.id}:${key}`, itemId: it.id, sheet: { accuracy, presentation: [item, item, item + 1] },
      })), DELAY + 300 + n * 200);
      console.log(`${name} (practice ${it.n}): accuracy ${accuracy / 10}, presentation ${(item * 3 + 1) / 10}`);
    }
    if (!p) return;
    if (p.phase === 'ready' && !v.ready) ws.send(JSON.stringify({ type: 'ready', performanceId: p.id }));
    if (p.phase === 'scoring' && !v.sent && !done.has(p.id) && n !== SILENT) {
      done.add(p.id);
      // Accuracy 3.0 to 3.6, presentation items 1.4 to 1.8: different per judge, so the trimming shows,
      // and shifted by up to 0.3 per performance, so athletes end up apart.
      const shift = SAME ? 0 : parseInt(p.id.slice(0, 2), 16) % 4;
      const accuracy = 30 + ((n * 3) % 7) + shift;
      const item = 14 + (n % 5) - (SAME ? 0 : parseInt(p.id.slice(2, 4), 16) % 3);
      setTimeout(() => ws.send(JSON.stringify({
        type: 'submit', id: `${p.id}:${key}`, performanceId: p.id, sheet: { accuracy, presentation: [item, item, Math.max(0, item - 1)] },
      })), DELAY + 300 + n * 200);
      console.log(`${name} (${v.seat}): accuracy ${accuracy / 10}, presentation ${(item * 3 - 1) / 10}`);
    }
  });
  ws.on('close', () => console.log(`${name}: closed`));
}

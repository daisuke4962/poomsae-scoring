// This phone's own secret. The server knows a judge by it, so a judge's link forwarded to someone
// else does not let that person score: their phone has a different key and has to be approved.
//
// The venue page is plain http, where crypto.randomUUID and crypto.subtle do not exist, but
// crypto.getRandomValues does.
const KEY = 'ps.deviceKey';

export function deviceKey(): string {
  try {
    const have = localStorage.getItem(KEY);
    if (have && /^[0-9a-f]{32}$/.test(have)) return have;
  } catch { /* private mode: a new key each time, so the host approves again */ }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const key = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  try { localStorage.setItem(KEY, key); } catch { /* not remembered */ }
  return key;
}

// Online, each performance is a YouTube video (unlisted, usually). The host pastes whatever link
// YouTube gave them; this pulls out the 11-character video ID and the start time, if the link has one.
// Taken from Scoring Test, with the start time added.

const ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * The video ID in a YouTube link, or in a bare ID. '' when there is none.
 * Accepts watch?v=, youtu.be/, shorts/, embed/ and live/ links, with or without extra parameters.
 */
export function parseYoutubeId(input: string): string {
  const s = input.trim();
  if (ID.test(s)) return s;
  let url: URL;
  try { url = new URL(/^[a-z]+:\/\//i.test(s) ? s : 'https://' + s); } catch { return ''; }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let id = '';
  if (host === 'youtu.be') id = url.pathname.split('/')[1] ?? '';
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = url.searchParams.get('v');
    if (v) id = v;
    else {
      const [kind, rest] = url.pathname.split('/').filter(Boolean);
      if (['shorts', 'embed', 'live', 'v'].includes(kind ?? '')) id = rest ?? '';
    }
  }
  return ID.test(id) ? id : '';
}

/**
 * Where the link says to start, in whole seconds: t=90, t=90s, t=1m30s, start=90. 0 when it says nothing.
 * Lets one long video hold several performances, each linked at its own start.
 */
export function parseYoutubeStart(input: string): number {
  const s = input.trim();
  let url: URL;
  try { url = new URL(/^[a-z]+:\/\//i.test(s) ? s : 'https://' + s); } catch { return 0; }
  const v = url.searchParams.get('t') ?? url.searchParams.get('start') ?? '';
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(v);
  if (!v || !m) return 0;
  return Math.min(36000, (Number(m[1] ?? 0) * 3600) + (Number(m[2] ?? 0) * 60) + Number(m[3] ?? 0));
}

export interface Video { id: string; start: number }

/** The video a link points at, or null when it is not a YouTube link. */
export function videoOf(link: string | undefined): Video | null {
  const id = link ? parseYoutubeId(link) : '';
  return id ? { id, start: parseYoutubeStart(link!) } : null;
}

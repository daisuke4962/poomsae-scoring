// The event's YouTube live stream at the top of a judge's phone, so one phone is enough to watch and
// score. It stays on between performances and in practice. The judge starts it once (a phone plays
// sound only after a tap); after that it runs at the live edge and nobody can pause it (see youtube.ts).
//
// A live stream reaches each viewer a few to tens of seconds late, and later still after a stall. Nothing
// here depends on that: the scoring opens at Shi-jak and waits for everyone. "Catch up" loads it again at
// the live edge.
import { useEffect, useRef, useState } from 'react';
import type { Video } from '@poomsae-scoring/shared';
import { YouTubeClip } from './youtube';
import type { Dict } from './i18n';

type Ui = 'idle' | 'starting' | 'playing' | 'stopped' | 'blocked' | 'error';

const PLAYING = 1, PAUSED = 2, ENDED = 0;
// YouTube's codes for a video its owner does not let other pages play.
const NOT_EMBEDDABLE = [101, 150, 153];

export function LivePane({ t, video }: { t: Dict; video: Video }) {
  const box = useRef<HTMLDivElement>(null);
  const clip = useRef<YouTubeClip | null>(null);
  const [ui, setUi] = useState<Ui>('idle');
  const uiRef = useRef<Ui>('idle');
  const set = (u: Ui) => { uiRef.current = u; setUi(u); };
  const [code, setCode] = useState<number | null>(null);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const c = new YouTubeClip(box.current!);
    clip.current = c;
    set('idle');
    setCode(null);
    c.onPlaying = () => { if (uiRef.current !== 'idle') set('playing'); };
    c.onError = n => { setCode(n); set('error'); };
    return () => { c.destroy(); clip.current = null; };
  }, [video.id]);

  async function go() {
    const c = clip.current;
    if (!c) return;
    set('starting');
    setCode(null);
    try {
      const r = await c.live(video.id);
      if (uiRef.current === 'error') return;
      if (r === 'blocked') set('blocked');
      else { set('playing'); setMuted(r === 'muted'); }
    } catch {
      set('error');
    }
  }

  // Follow the player: the phone can stop it (sent to the background), and a stream can end.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const c = clip.current;
      const u = uiRef.current;
      if (!c || u === 'idle' || u === 'starting' || u === 'error') return;
      const st = c.state;
      if (st === PLAYING) { if (u !== 'playing') set('playing'); setMuted(c.muted); }
      else if ((st === PAUSED || st === ENDED) && u === 'playing') set('stopped');
    }, 700);
    return () => window.clearInterval(timer);
  }, [video.id]);

  const watch = `https://www.youtube.com/watch?v=${video.id}`;
  return (
    <div className="video live">
      <div className="video-box" ref={box} hidden={ui === 'idle' || ui === 'error'} />
      <div className="video-bar">
        {ui === 'idle' && (
          <>
            <span className="muted small grow">{t.liveIntro}</span>
            <button className="btn primary" onClick={() => void go()}>{t.liveWatch}</button>
          </>
        )}
        {ui === 'starting' && <span className="muted small">{t.videoLoading}</span>}
        {ui === 'blocked' && <span className="warn-text">{t.videoTapPlay}</span>}
        {ui === 'playing' && (
          <>
            <span className="live-dot">LIVE</span>
            <span className="grow" />
            {muted && <button className="btn sm" onClick={() => { clip.current?.unmute(); setMuted(false); }}>{t.videoSoundOn}</button>}
            <button className="btn sm ghost" onClick={() => void go()}>{t.liveCatchUp}</button>
          </>
        )}
        {ui === 'stopped' && (
          <>
            <span className="muted small grow">{t.liveStopped}</span>
            <button className="btn primary" onClick={() => void go()}>{t.liveBack}</button>
          </>
        )}
        {ui === 'error' && (
          <>
            <span className="warn-text small grow">{code !== null && NOT_EMBEDDABLE.includes(code) ? t.liveNoEmbed : t.liveFailed}</span>
            <a className="btn sm" href={watch} target="_blank" rel="noopener noreferrer">{t.liveOpenYoutube}</a>
            <button className="btn sm ghost" onClick={() => void go()}>{t.tryAgain}</button>
          </>
        )}
      </div>
    </div>
  );
}

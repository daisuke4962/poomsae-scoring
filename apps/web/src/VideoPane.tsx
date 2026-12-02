// A performance's YouTube video, online: on a judge's phone, and on the host's screen so the host can
// keep the recorder's time and boundary count. It loads while the athlete is called, so Shi-jak starts
// it at once.
//
// Two ways to start (the tournament's playback setting):
// - auto:   Shi-jak starts it. A phone that joins or reloads late starts where everyone else is.
// - button: after Shi-jak, the judge presses play. A reload carries on from where it was.
// Either way the frame is covered (see youtube.ts), so nobody pauses, rewinds or leaves the page by
// touching it. If the phone stops it anyway (sent to the background), a button carries on.
import { useEffect, useRef, useState } from 'react';
import type { Phase, Video } from '@poomsae-scoring/shared';
import { YouTubeClip } from './youtube';
import type { Dict } from './i18n';

export type VideoStatus = 'loading' | 'ready' | 'failed';
type Ui = 'idle' | 'playing' | 'paused' | 'ended' | 'blocked';

interface Saved { at: number; ended: boolean }

const PLAYING = 1, PAUSED = 2, ENDED = 0;
// Joining later than this after Shi-jak starts the video where the others are, not at the beginning.
const LATE_S = 2;

export function VideoPane({ t, performanceId, video, phase, starts, startedAt, skew, onStatus }: {
  t: Dict;
  performanceId: string;
  video: Video;
  phase: Phase;
  starts: 'auto' | 'button';
  startedAt: number | null;            // Shi-jak, on the host PC's clock
  skew: number;                        // the host PC's clock minus this device's, in ms
  onStatus?: (s: VideoStatus) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const clip = useRef<YouTubeClip | null>(null);
  const prepared = useRef<Promise<void> | null>(null);
  const begun = useRef(false);
  const [status, setStatus] = useState<VideoStatus>('loading');
  const [ui, setUi] = useState<Ui>('idle');
  const [muted, setMuted] = useState(false);
  const statusRef = useRef(onStatus);
  statusRef.current = onStatus;

  const key = `ps.video.${performanceId}`;
  const saved = (): Saved | null => { try { return JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { return null; } };
  const save = (s: Saved) => { try { sessionStorage.setItem(key, JSON.stringify(s)); } catch { /* not kept */ } };

  useEffect(() => {
    const c = new YouTubeClip(box.current!);
    clip.current = c;
    begun.current = false;
    setUi('idle');
    setStatus('loading');
    statusRef.current?.('loading');
    c.onPlaying = () => { if (begun.current) setUi('playing'); };
    c.onEnded = () => { if (begun.current) { setUi('ended'); save({ at: c.time, ended: true }); } };
    const s = saved();
    prepared.current = c.prepare(video.id, s && starts === 'button' ? s.at : video.start).then(
      () => { setStatus('ready'); statusRef.current?.('ready'); },
      () => { setStatus('failed'); statusRef.current?.('failed'); },
    );
    if (s?.ended) { begun.current = true; setUi('ended'); }
    return () => { c.destroy(); clip.current = null; };
  }, [performanceId, video.id, video.start]); // eslint-disable-line react-hooks/exhaustive-deps

  async function go(from: number) {
    const c = clip.current;
    if (!c) return;
    begun.current = true;
    await prepared.current?.catch(() => {});
    const r = await c.play(from);
    if (r === 'blocked') setUi('blocked');
    else { setUi('playing'); setMuted(r === 'muted'); }
  }

  // Shi-jak starts it, when the host starts it for everyone.
  useEffect(() => {
    if (phase !== 'scoring' || starts !== 'auto' || begun.current || saved()?.ended) return;
    const elapsed = startedAt === null ? 0 : (Date.now() + skew - startedAt) / 1000;
    void go(video.start + (elapsed > LATE_S ? elapsed : 0));
  }, [phase, starts, performanceId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow what the player is doing, and remember the position for a reload.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const c = clip.current;
      if (!c || !begun.current) return;
      const st = c.state;
      if (st === PLAYING) { setUi('playing'); setMuted(c.muted); save({ at: c.time, ended: false }); }
      else if (st === PAUSED) setUi(u => (u === 'blocked' ? u : 'paused'));
      else if (st === ENDED) setUi('ended');
    }, 500);
    return () => window.clearInterval(timer);
  }, [performanceId]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = saved();
  return (
    <div className="video">
      <div className="video-box" ref={box} />
      <div className="video-bar">
        {status === 'loading' && ui === 'idle' && <span className="muted small">{t.videoLoading}</span>}
        {status === 'failed' && ui === 'idle' && <span className="warn-text small">{t.videoFailed}</span>}
        {status === 'ready' && ui === 'idle' && (starts === 'auto'
          ? <span className="muted small">{t.videoAtStart}</span>
          : <>
              <span className="muted small grow">{t.videoSelf}</span>
              <button className="btn primary" disabled={phase !== 'scoring'}
                onClick={() => void go(s ? s.at : video.start)}>{s ? t.videoResume : t.videoPlay}</button>
            </>)}
        {ui === 'blocked' && <span className="warn-text">{t.videoTapPlay}</span>}
        {ui === 'paused' && <button className="btn primary" onClick={() => clip.current?.resume()}>{t.videoResume}</button>}
        {ui === 'ended' && <span className="muted small">{t.videoEnded}</span>}
        {ui === 'playing' && muted && (
          <button className="btn sm" onClick={() => { clip.current?.unmute(); setMuted(false); }}>{t.videoSoundOn}</button>
        )}
      </div>
    </div>
  );
}

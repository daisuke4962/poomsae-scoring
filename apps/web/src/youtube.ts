// Plays a performance's YouTube video, online, on a judge's phone and on the host's screen. Taken from
// Scoring Test (the kyorugi app), where it was built and tried on real phones; resume() and state added.
//
// What the prototype (2026-11-29) taught:
// - getCurrentTime() moves on every frame, and taps timed with it matched the local file within
//   10 ms. So a press is timed exactly as it is with the file: the player's own position.
// - Anything touchable inside the YouTube frame is trouble. Its play button starts the video behind
//   the app's back, a touch pauses it, and its title or logo opens the YouTube app and sends the page
//   away. So a transparent shield covers the frame. It comes off only when the phone will not start
//   the video by itself, so the trainee can press YouTube's own play button, and goes back on as
//   soon as the video plays.

interface YTPlayer {
  loadVideoById(o: { videoId: string; startSeconds?: number }): void;
  cueVideoById(o: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(s: number, allowSeekAhead: boolean): void;
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  getCurrentTime(): number;
  getPlayerState(): number;
  getVideoData?(): { video_id?: string };
  destroy(): void;
}
interface YTNamespace {
  Player: new (el: HTMLElement, opts: object) => YTPlayer;
}
declare global {
  interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void }
}

const PLAYING = 1, ENDED = 0;
let apiReady: Promise<YTNamespace> | null = null;

/** Load YouTube's IFrame Player API once. */
function loadApi(): Promise<YTNamespace> {
  if (apiReady) return apiReady;
  apiReady = new Promise((resolve, reject) => {
    if (window.YT?.Player) { resolve(window.YT); return; }
    const before = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { before?.(); resolve(window.YT!); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { apiReady = null; reject(new Error('YouTube could not be reached')); };
    document.head.append(s);
  });
  return apiReady;
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

export type PlayOutcome = 'sound' | 'muted' | 'blocked';

export class YouTubeClip {
  private player: YTPlayer | null = null;
  private ready: Promise<void> | null = null;
  private shield: HTMLDivElement;
  private holder: HTMLDivElement;
  private videoId = '';
  private preparing = false;   // the silent warm-up play is not the question starting
  /** Called when the video starts playing for any reason (including YouTube's own button). */
  onPlaying: () => void = () => {};
  /** Called when the video reaches its end. */
  onEnded: () => void = () => {};
  /** Called when YouTube will not play it: 101, 150 or 153 when its owner does not allow it inside other pages. */
  onError: (code: number) => void = () => {};

  constructor(private host: HTMLElement) {
    this.holder = document.createElement('div');
    this.holder.className = 'yt-holder';
    this.shield = document.createElement('div');
    this.shield.className = 'yt-shield';
    host.append(this.holder, this.shield);
  }

  private init(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = loadApi().then(YT => new Promise<void>(resolve => {
      const el = document.createElement('div');
      this.holder.append(el);
      this.player = new YT.Player(el, {
        width: '100%', height: '100%',
        playerVars: { playsinline: 1, controls: 0, disablekb: 1, rel: 0, fs: 0, iv_load_policy: 3, origin: location.origin },
        events: {
          onReady: () => resolve(),
          onStateChange: (e: { data: number }) => {
            if (e.data === PLAYING && !this.preparing) { this.setShield(true); this.onPlaying(); }
            if (e.data === ENDED) this.onEnded();
          },
          onError: (e: { data: number }) => this.onError(e.data),
        },
      });
    }));
    this.ready.catch(() => { this.ready = null; });
    return this.ready;
  }

  /**
   * Get the video to `start` and ready to play. It plays a moment silently first, which makes the
   * phone fetch the start of it, then waits paused at `start`.
   */
  async prepare(videoId: string, start: number): Promise<void> {
    await this.init();
    const p = this.player!;
    this.setShield(true);
    const same = this.videoId === videoId;
    this.videoId = videoId;
    this.preparing = true;
    try {
      p.mute();
      if (same) p.seekTo(start, true);
      else p.loadVideoById({ videoId, startSeconds: start });
      p.playVideo();
      // Muted playback is allowed everywhere; give it a few seconds to get going.
      const t0 = performance.now();
      while (p.getPlayerState() !== PLAYING && performance.now() - t0 < 8000) await wait(100);
      p.pauseVideo();
      p.seekTo(start, true);
      p.unMute();
    } finally {
      this.preparing = false;
    }
  }

  /**
   * Play from `start`. With sound if the phone allows it, otherwise muted, otherwise the shield comes
   * off and the trainee has to press YouTube's play button ('blocked'; onPlaying fires when they do).
   */
  async play(start: number): Promise<PlayOutcome> {
    await this.init();
    const p = this.player!;
    p.seekTo(start, true);
    p.unMute();
    p.playVideo();
    if (await this.playingWithin(1500)) return 'sound';
    p.mute();
    p.playVideo();
    if (await this.playingWithin(1500)) return 'muted';
    this.setShield(false);
    return 'blocked';
  }

  /**
   * A live stream, from where it is now (loading it again is how to catch up after falling behind).
   * With sound if the phone allows it, otherwise muted, otherwise the shield comes off as in play().
   */
  async live(videoId: string): Promise<PlayOutcome> {
    await this.init();
    const p = this.player!;
    this.videoId = videoId;
    this.setShield(true);
    p.unMute();
    p.loadVideoById({ videoId });
    p.playVideo();
    if (await this.playingWithin(5000)) return 'sound';
    p.mute();
    p.playVideo();
    if (await this.playingWithin(2000)) return 'muted';
    this.setShield(false);
    return 'blocked';
  }

  /** Sound back on, from a tap of the trainee's own (a muted start can usually be unmuted then). */
  unmute() { this.player?.unMute(); }
  get muted() { return this.player?.isMuted() ?? false; }

  pause() { this.player?.pauseVideo(); this.setShield(true); }

  /** Carry on from where it stopped (it can stop when the phone goes to the background). */
  resume() { this.player?.playVideo(); }

  /** YouTube's player state: -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued. */
  get state(): number { return this.player?.getPlayerState() ?? -1; }

  /** Seconds into the clip: what a press is timed by. */
  get time(): number { return this.player?.getCurrentTime() ?? 0; }
  get playing(): boolean { return this.player?.getPlayerState() === PLAYING; }

  destroy() {
    try { this.player?.destroy(); } catch { /* already gone */ }
    this.player = null;
    this.ready = null;
    this.holder.remove();
    this.shield.remove();
  }

  private async playingWithin(ms: number) {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (this.player?.getPlayerState() === PLAYING) return true;
      await wait(100);
    }
    return false;
  }

  private setShield(on: boolean) { this.shield.style.display = on ? '' : 'none'; }
}

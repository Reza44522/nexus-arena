import { useEffect, useRef, useState } from 'react';
import { Play, Pause, SkipBack, SkipForward, Volume2, VolumeX, Music, ChevronDown, ListMusic } from 'lucide-react';
import { cn } from '../../utils/cn';

/* 🎵 لیست آهنگ‌های پیش‌فرض */
const TRACKS = [
  { id: 1, title: 'Cyber Dreams', artist: 'NexusArena', src: '/audio/track1.mp3', cover: '🎧', accent: 'from-cyan-400 to-blue-500' },
  { id: 2, title: 'Neon Nights', artist: 'MafiaGANG', src: '/audio/track2.mp3', cover: '🌃', accent: 'from-fuchsia-500 to-purple-600' },
  { id: 3, title: 'Arena Battle Theme', artist: 'NexusArena', src: '/audio/track3.mp3', cover: '⚔️', accent: 'from-rose-500 to-red-600' },
  { id: 4, title: 'Midnight Lobby', artist: 'NexusArena', src: '/audio/track4.mp3', cover: '🌙', accent: 'from-emerald-400 to-teal-500' },
];

/* ─────────── MusicPlayer v11 — clean audio deck ─────────── */
export default function MusicPlayer() {
  const audioRef = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTrack, setCurrentTrack] = useState(0);
  const [volume, setVolume] = useState(0.5);
  const [isMuted, setIsMuted] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [showList, setShowList] = useState(false);
  const resumeWantedRef = useRef(false);
  const track = TRACKS[currentTrack];

  /* 🌐 اعلام وضعیت پخش به سیستم اخطار */
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.__NEXUS_MUSIC_PLAYING__ = isPlaying;
    window.NEXUS_MUSIC_PLAYING = isPlaying;
  }, [isPlaying]);

  /* همگام‌سازی وضعیت با رویدادهای واقعی عنصر صوتی */
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    return () => {
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
    };
  }, []);

  /* کنترل از بیرون (توقف/ادامه توسط سیستم اخطار) */
  useEffect(() => {
    const pause = () => {
      const audio = audioRef.current;
      if (!audio) return;
      resumeWantedRef.current = !audio.paused;
      if (!audio.paused) audio.pause();
      setIsPlaying(false);
    };
    const resume = () => {
      const audio = audioRef.current;
      if (!audio || !resumeWantedRef.current) return;
      resumeWantedRef.current = false;
      audio.play().then(() => setIsPlaying(true)).catch(() => {});
    };
    window.addEventListener('nexus-music-pause', pause);
    window.addEventListener('nexus-music-resume', resume);
    return () => {
      window.removeEventListener('nexus-music-pause', pause);
      window.removeEventListener('nexus-music-resume', resume);
    };
  }, []);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      if (audio.paused) await audio.play();
      else audio.pause();
    } catch (err) {
      console.error('Audio error:', err);
    }
  };

  const nextTrack = () => setCurrentTrack((c) => (c + 1) % TRACKS.length);
  const prevTrack = () => setCurrentTrack((c) => (c - 1 + TRACKS.length) % TRACKS.length);
  const toggleMute = () => setIsMuted((m) => !m);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = isMuted ? 0 : volume;
  }, [volume, isMuted]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;
    setProgress(0);
    setDuration(0);
    let raf = 0;
    let last = 0;
    const onTime = () => {
      const now = performance.now();
      if (now - last < 220) return;
      last = now;
      setProgress(audio.currentTime);
      setDuration(audio.duration || 0);
    };
    const onMeta = () => setDuration(audio.duration || 0);
    const onEnd = () => nextTrack();
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('ended', onEnd);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('ended', onEnd);
    };
  }, [currentTrack]);

  /* وقتی آهنگ عوض شد، اگه در حال پخش بودیم پلی بشه */
  useEffect(() => {
    if (isPlaying && audioRef.current) {
      audioRef.current.play().catch(() => {});
    }
    // eslint-disable-next-line
  }, [currentTrack]);

  const fmt = (s) => {
    if (!s || isNaN(s)) return '0:00';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  const seekTo = (e) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    audio.currentTime = pct * duration;
    setProgress(pct * duration);
  };

  const pct = duration ? Math.min(100, (progress / duration) * 100) : 0;

  return (
    <>
      <audio ref={audioRef} src={track.src} preload="metadata" />

      <div className="fixed bottom-4 left-4 z-40 w-14">
        {/* پنل پخش‌کننده */}
        {expanded && (
          <div className="nx-rise absolute bottom-full left-0 mb-3 w-[21rem] max-w-[calc(100vw-2rem)] rounded-2xl border border-white/10 bg-[#0a101d] p-4 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.95)]">
            {/* هدر */}
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-2.5">
              <span className="flex items-center gap-2 font-display text-[10px] font-bold uppercase tracking-[0.22em] text-cyan-300">
                <span className={cn('h-1.5 w-1.5 rounded-full', isPlaying ? 'bg-emerald-400' : 'bg-slate-500')} />
                {isPlaying ? 'Now Playing' : 'Audio Deck'}
              </span>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                aria-label="بستن پخش‌کننده"
                className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 transition hover:bg-white/[0.06] hover:text-white"
              >
                <ChevronDown size={15} />
              </button>
            </div>

            {/* کاور + اطلاعات */}
            <div className="mt-4 flex items-center gap-3.5">
              <div className={cn('grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]', track.accent)}>
                {track.cover}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-sm font-bold text-white">{track.title}</p>
                <p className="truncate text-xs text-slate-400">{track.artist}</p>
                {isPlaying && (
                  <div className="nx-eq mt-2 flex h-4 items-end gap-[3px]" aria-hidden="true">
                    {[1, 2, 3, 4].map((b) => (
                      <span key={b} style={{ animationDelay: `${b * 0.12}s` }} className="w-[3px] rounded-full bg-cyan-300/80" />
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* نوار پیشرفت */}
            <div dir="ltr" className="mt-4">
              <div onClick={seekTo} className="group relative h-1.5 cursor-pointer rounded-full bg-white/[0.08]">
                <div
                  className={cn('absolute inset-y-0 left-0 rounded-full bg-gradient-to-r', track.accent)}
                  style={{ width: `${pct}%` }}
                />
                <div
                  className="absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-white opacity-0 shadow transition-opacity group-hover:opacity-100"
                  style={{ left: `calc(${pct}% - 6px)` }}
                />
              </div>
              <div className="mt-1.5 flex justify-between text-[10px] tabular-nums text-slate-500">
                <span>{fmt(progress)}</span>
                <span>{fmt(duration)}</span>
              </div>
            </div>

            {/* کنترل‌ها */}
            <div className="mt-3 flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={prevTrack}
                aria-label="آهنگ قبلی"
                className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-slate-300 transition hover:border-cyan-300/30 hover:text-cyan-200"
              >
                <SkipBack size={15} />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'توقف' : 'پخش'}
                className={cn('grid h-12 w-12 place-items-center rounded-xl bg-gradient-to-br text-slate-950 transition hover:brightness-110 active:scale-95', track.accent)}
              >
                {isPlaying ? <Pause size={19} /> : <Play size={19} className="ml-0.5" />}
              </button>
              <button
                type="button"
                onClick={nextTrack}
                aria-label="آهنگ بعدی"
                className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-slate-300 transition hover:border-cyan-300/30 hover:text-cyan-200"
              >
                <SkipForward size={15} />
              </button>
            </div>

            {/* ولوم + لیست */}
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? 'باصدا' : 'بی‌صدا'}
                className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 transition hover:bg-white/[0.06] hover:text-white"
              >
                {isMuted || volume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={isMuted ? 0 : volume}
                aria-label="میزان صدا"
                onChange={(e) => {
                  setVolume(parseFloat(e.target.value));
                  setIsMuted(false);
                }}
                className="flex-1 accent-cyan-400"
              />
              <button
                type="button"
                onClick={() => setShowList((v) => !v)}
                aria-label="لیست آهنگ‌ها"
                className={cn('grid h-7 w-7 place-items-center rounded-lg transition', showList ? 'bg-cyan-400/15 text-cyan-300' : 'text-slate-400 hover:bg-white/[0.06] hover:text-white')}
              >
                <ListMusic size={14} />
              </button>
            </div>

            {/* پلی‌لیست */}
            {showList && (
              <div className="chat-scroll mt-3 max-h-44 space-y-1 overflow-y-auto pl-0.5">
                {TRACKS.map((t, i) => (
                  <button
                    type="button"
                    key={t.id}
                    onClick={() => setCurrentTrack(i)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-xl border p-2 text-right transition',
                      i === currentTrack ? 'border-cyan-300/25 bg-cyan-400/[0.08]' : 'border-transparent bg-white/[0.02] hover:bg-white/[0.05]'
                    )}
                  >
                    <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br text-base', t.accent)}>{t.cover}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-white">{t.title}</p>
                      <p className="truncate text-[10px] text-slate-500">{t.artist}</p>
                    </div>
                    {i === currentTrack && isPlaying && (
                      <span className="nx-eq flex h-4 items-end gap-[2px]" aria-hidden="true">
                        {[1, 2, 3].map((b) => (
                          <span key={b} style={{ animationDelay: `${b * 0.14}s` }} className="w-[2px] rounded-full bg-cyan-300" />
                        ))}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* دکمه شناور اصلی */}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label={expanded ? 'بستن پخش‌کننده موسیقی' : 'پخش‌کننده موسیقی'}
          title={isPlaying ? track.title : 'پخش موسیقی'}
          className="group relative grid h-14 w-14 place-items-center overflow-hidden rounded-full border border-cyan-300/25 bg-gradient-to-br from-[#101a2e] to-[#0a101d] text-cyan-200 shadow-[0_14px_36px_-16px_rgba(0,0,0,0.95)] transition hover:border-cyan-300/45 hover:text-white active:scale-95"
        >
          {isPlaying ? (
            <span className="nx-eq flex h-5 items-end gap-[3px]" aria-hidden="true">
              {[1, 2, 3].map((b) => (
                <span key={b} style={{ animationDelay: `${b * 0.14}s` }} className="w-[3px] rounded-full bg-cyan-200" />
              ))}
            </span>
          ) : (
            <Music size={21} />
          )}
        </button>
      </div>
    </>
  );
}

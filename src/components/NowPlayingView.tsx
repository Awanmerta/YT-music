import { useEffect, useRef, useState } from 'react';
import { AudioLines, Disc3, Play, RefreshCw, Trash2, Youtube } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { formatTime } from '../data/catalog';
import { NowPlayingTab, Track } from '../types/music';
import { AlbumArtwork } from './AlbumArtwork';

interface NowPlayingViewProps {
  currentTrack: Track;
  isPlaying: boolean;
  currentTime: number;
  queue: Track[];
  relatedTracks: Track[];
  activeTab: NowPlayingTab;
  showVideoStage: boolean;
  isLoadingTrackMeta: boolean;
  onToggleVideoStage: (show: boolean) => void;
  onChangeTab: (tab: NowPlayingTab) => void;
  onPlayTrack: (track: Track) => void;
  onRemoveFromQueue: (trackId: string) => void;
  onSeek: (time: number) => void;
  onRetryLyrics?: () => void;
  onOpenTrackContextMenu?: (track: Track, x: number, y: number) => void;
  onClose: () => void;
}

export function NowPlayingView({
  currentTrack,
  isPlaying,
  currentTime,
  queue,
  relatedTracks,
  activeTab,
  showVideoStage,
  isLoadingTrackMeta,
  onToggleVideoStage,
  onChangeTab,
  onPlayTrack,
  onRemoveFromQueue,
  onSeek,
  onRetryLyrics,
  onOpenTrackContextMenu,
}: NowPlayingViewProps) {
  const [mediaMode, setMediaMode] = useState<'artwork' | 'visualizer'>('artwork');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeLyricRef = useRef<HTMLButtonElement>(null);

  // Live Canvas Audio Spectrum Visualizer
  useEffect(() => {
    if (mediaMode !== 'visualizer') return;
    let rafId = 0;
    const buffer = new Uint8Array(new ArrayBuffer(64));

    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          audioEngine.getFrequencyData(buffer);
          const barCount = 36;
          const gap = 4;
          const barWidth = (w - gap * (barCount - 1)) / barCount;

          const rootStyles = getComputedStyle(document.documentElement);
          const accentHex = rootStyles.getPropertyValue('--accent-500-hex').trim() || '#f43f5e';
          const accentRgb = rootStyles.getPropertyValue('--accent-500-rgb').trim() || '244, 63, 94';

          for (let i = 0; i < barCount; i++) {
            const val = buffer[i] || (isPlaying ? 18 + Math.sin(Date.now() * 0.004 + i) * 10 : 4);
            const normalized = Math.max(0.06, val / 255);
            const barHeight = normalized * (h - 24);
            const x = i * (barWidth + gap);
            const y = h - barHeight - 8;

            const gradient = ctx.createLinearGradient(0, y, 0, h);
            gradient.addColorStop(0, accentHex);
            gradient.addColorStop(1, `rgba(${accentRgb}, 0.25)`);
            ctx.fillStyle = gradient;

            ctx.beginPath();
            ctx.roundRect(x, y, barWidth, barHeight, 3);
            ctx.fill();
          }
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [mediaMode, isPlaying]);

  // Determine active lyric line
  const activeLyricIndex =
    currentTrack.lyrics.length === 0 || currentTime < currentTrack.lyrics[0].time
      ? -1
      : currentTrack.lyrics.reduce((acc, line, idx) => {
          return currentTime >= line.time ? idx : acc;
        }, 0);

  // Smoothly keep the active lyric centered while Lyrics tab is visible
  useEffect(() => {
    if (activeTab !== 'lyrics' || activeLyricIndex < 0) return;
    activeLyricRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [activeTab, activeLyricIndex]);

  return (
    <div className="flex-1 overflow-hidden flex flex-col lg:flex-row gap-8 px-6 lg:px-12 py-8 rounded-xl border border-black/[0.06] dark:border-white/[0.04] bg-white dark:bg-[#121212]">
      {/* Left Stage: Square Artwork / Visualizer / YouTube Video */}
      <div className="lg:w-[46%] flex flex-col items-center justify-center shrink-0">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-black/[0.05] dark:bg-white/[0.06] border border-black/[0.08] dark:border-white/[0.08] mb-5">
          <button
            type="button"
            onClick={() => {
              onToggleVideoStage(false);
              setMediaMode('artwork');
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              !showVideoStage && mediaMode === 'artwork'
                ? 'bg-white dark:bg-[#2a2a2f] text-zinc-900 dark:text-white shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            <Disc3 size={13} />
            <span>Song</span>
          </button>

          {currentTrack.source === 'youtube' ? (
            <button
              type="button"
              onClick={() => onToggleVideoStage(true)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                showVideoStage
                  ? 'bg-white dark:bg-[#2a2a2f] text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              <Youtube size={13} />
              <span>Video</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onToggleVideoStage(false);
                setMediaMode('visualizer');
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                mediaMode === 'visualizer'
                  ? 'bg-white dark:bg-[#2a2a2f] text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              <AudioLines size={13} />
              <span>Spectrum</span>
            </button>
          )}
        </div>

        <div className="w-full max-w-[380px] aspect-square rounded-xl overflow-hidden border border-black/10 dark:border-white/10 shadow-2xl bg-zinc-900 flex items-center justify-center relative">
          {currentTrack.source === 'youtube' && showVideoStage ? (
            <div className="text-center p-6 text-xs text-zinc-400">
              YouTube Video Player is docked in the bottom-right video window.
            </div>
          ) : mediaMode === 'artwork' || currentTrack.source === 'youtube' ? (
            <AlbumArtwork
              src={currentTrack.artwork}
              alt={`${currentTrack.album} cover`}
              size="xl"
              className="w-full h-full"
            />
          ) : (
            <div className="w-full h-full flex flex-col justify-between p-6 bg-gradient-to-b from-zinc-900 to-black">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Live Audio Spectrum</span>
                <span className="font-mono tabular-nums">{currentTrack.synth.bpm} BPM</span>
              </div>
              <canvas
                ref={canvasRef}
                width={340}
                height={220}
                className="w-full h-56"
              />
              <div className="text-center">
                <p className="text-sm font-medium text-white truncate">{currentTrack.title}</p>
                <p className="text-xs text-zinc-400 truncate">{currentTrack.artist}</p>
              </div>
            </div>
          )}
        </div>

        <div className="mt-5 text-center max-w-[380px]">
          <h2 className="font-display text-xl font-bold text-zinc-900 dark:text-white truncate">
            {currentTrack.title}
          </h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            {currentTrack.artist} · {currentTrack.album} · {currentTrack.year}
          </p>
          {currentTrack.source === 'youtube' && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-rose-500">
              <Youtube size={14} />
              <span>Streaming from YouTube Music</span>
            </p>
          )}
        </div>
      </div>

      {/* Right Stage: Tabbed Queue / Lyrics / Related */}
      <div className="flex-1 flex flex-col min-h-0 max-w-2xl">
        <div className="flex items-center border-b border-black/10 dark:border-white/[0.08] gap-6 shrink-0">
          {(
            [
              { id: 'up-next', label: 'Up Next' },
              { id: 'lyrics', label: 'Lyrics' },
              { id: 'related', label: 'Related' },
            ] as Array<{ id: NowPlayingTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'border-rose-600 text-zinc-950 dark:text-white'
                  : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto pt-4 pr-1 space-y-1">
          {activeTab === 'up-next' && (
            <>
              {queue.length === 0 ? (
                <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                  Your queue is empty. Select any track to play.
                </div>
              ) : (
                queue.map((item, idx) => {
                  const active = item.id === currentTrack.id;
                  return (
                    <div
                      key={`${item.id}-${idx}`}
                      onContextMenu={(e) => {
                        if (!onOpenTrackContextMenu) return;
                        e.preventDefault();
                        e.stopPropagation();
                        onOpenTrackContextMenu(item, e.clientX, e.clientY);
                      }}
                      className={`group flex items-center gap-3 px-3 py-2 rounded-lg transition-colors ${
                        active
                          ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                          : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onPlayTrack(item)}
                        className="relative w-10 h-10 rounded overflow-hidden shrink-0 border border-black/10 dark:border-white/10"
                      >
                        <AlbumArtwork src={item.artwork} alt={item.album} size="xs" className="w-full h-full" />
                        <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                          <Play size={14} fill="currentColor" />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onPlayTrack(item)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <p
                          className={`text-[13.5px] font-medium truncate ${
                            active ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-900 dark:text-zinc-100'
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                          {item.artist} · {item.album}
                        </p>
                      </button>

                      <span className="text-xs font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                        {formatTime(item.duration)}
                      </span>

                      {!active && (
                        <button
                          type="button"
                          onClick={() => onRemoveFromQueue(item.id)}
                          aria-label={`Remove ${item.title} from queue`}
                          className="w-7 h-7 flex items-center justify-center rounded text-zinc-400 opacity-0 group-hover:opacity-100 hover:text-rose-500 transition-opacity"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </>
          )}

          {activeTab === 'lyrics' && (
            <div className="py-4 space-y-2">
              {isLoadingTrackMeta ? (
                <div className="space-y-3 py-2">
                  <div className="h-5 w-3/4 rounded bg-black/10 dark:bg-white/10 animate-pulse" />
                  <div className="h-5 w-2/3 rounded bg-black/10 dark:bg-white/10 animate-pulse" />
                  <div className="h-5 w-4/5 rounded bg-black/10 dark:bg-white/10 animate-pulse" />
                  <div className="h-5 w-1/2 rounded bg-black/10 dark:bg-white/10 animate-pulse" />
                </div>
              ) : currentTrack.lyrics.length === 0 ? (
                <div className="py-8 flex flex-col items-start gap-3">
                  <p className="text-sm text-zinc-500 dark:text-zinc-400">
                    No lyrics found for this track yet.
                  </p>
                  {onRetryLyrics && (
                    <button
                      type="button"
                      onClick={onRetryLyrics}
                      className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-black/[0.06] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-zinc-800 dark:text-zinc-200 transition-colors"
                    >
                      <RefreshCw size={13} />
                      <span>Search lyrics again</span>
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <p className="px-3 pb-2 text-[11px] text-zinc-400 dark:text-zinc-500">
                    Click any line to jump to that timestamp
                  </p>
                  {currentTrack.lyrics.map((line, i) => {
                    const isCurrentLine = i === activeLyricIndex;
                    return (
                      <button
                        key={`${line.time}-${i}`}
                        ref={isCurrentLine ? activeLyricRef : undefined}
                        type="button"
                        onClick={() => onSeek(line.time)}
                        className={`block w-full text-left px-3 py-2 rounded-lg transition-all ${
                          isCurrentLine
                            ? 'text-zinc-950 dark:text-white bg-rose-500/10 dark:bg-white/[0.08] font-display text-lg font-semibold'
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 text-base'
                        }`}
                      >
                        <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500 mr-3">
                          {formatTime(line.time)}
                        </span>
                        {line.text}
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          )}

          {activeTab === 'related' && (
            <div className="space-y-1">
              {relatedTracks.map((rel) => (
                <button
                  key={rel.id}
                  type="button"
                  onClick={() => onPlayTrack(rel)}
                  onContextMenu={(e) => {
                    if (!onOpenTrackContextMenu) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onOpenTrackContextMenu(rel, e.clientX, e.clientY);
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-black/[0.04] dark:hover:bg-white/[0.05] text-left transition-colors"
                >
                  <AlbumArtwork
                    src={rel.artwork}
                    alt={rel.album}
                    size="xs"
                    className="w-10 h-10 rounded border border-black/10 dark:border-white/10 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-[13.5px] font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {rel.title}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {rel.artist} · {rel.genre}
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                    {formatTime(rel.duration)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

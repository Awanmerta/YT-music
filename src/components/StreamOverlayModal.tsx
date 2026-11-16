import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Cast, Check, Copy, ExternalLink, Eye, EyeOff, Music2, Sparkles, X } from 'lucide-react';
import { formatTime } from '../data/catalog';
import { LyricLine, Track } from '../types/music';
import { hexToRgb, mixRgb, normalizeHexColor } from '../utils/accentColor';

export type StreamOverlayStyle = 'glass' | 'solid' | 'minimal';

export interface StreamOverlayState {
  trackId: string | null;
  title: string;
  artist: string;
  album: string;
  artwork: string;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  accentColor: string;
  theme?: 'dark' | 'light';
  lyrics?: LyricLine[];
  updatedAt: number;
}

interface StreamOverlayOptions {
  style: StreamOverlayStyle;
  hidePaused: boolean;
  showArtwork: boolean;
  showSlider: boolean;
  showLyrics: boolean;
}

function createSeededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const OVERLAY_REVEAL_LOBES = (() => {
  const rand = createSeededRandom(4291);
  return Array.from({ length: 20 }, (_, i) => ({
    angle: (i / 20) * Math.PI * 2 + (rand() - 0.5) * 0.25,
    speedScale: 0.78 + rand() * 0.48,
    radiusRatio: 0.26 + rand() * 0.2,
  }));
})();

interface CorruptionBarMistCanvasProps {
  accentColor: string;
  theme: 'dark' | 'light';
  styleMode: StreamOverlayStyle;
}

function CorruptionBarMistCanvas({ accentColor, theme, styleMode }: CorruptionBarMistCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const paintMist = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.floor(width * dpr));
    const targetH = Math.max(1, Math.floor(height * dpr));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const normalized = normalizeHexColor(accentColor);
    const accentRgb = hexToRgb(normalized);

    const settleVeilRgb: [number, number, number] =
      theme === 'light'
        ? hexToRgb(mixRgb([228, 228, 234], accentRgb, 0.13))
        : hexToRgb(mixRgb([6, 6, 10], accentRgb, 0.06));
    const restingVeilRgb: [number, number, number] =
      theme === 'light'
        ? settleVeilRgb
        : hexToRgb(mixRgb([36, 36, 44], accentRgb, 0.24));

    // Match the persistent resting corruption mist geometry from the main screen
    const originX = width * 0.84;
    const originY = height * 0.16;
    const maxRadius = Math.hypot(width * 0.9, height * 1.8);
    const q = 0.58;
    const eased = 1 - Math.pow(1 - q, 2.0);
    const holeR = Math.max(1, maxRadius * eased * 1.3);

    // Base mist shadow fill so minimal mode still carries the persistent corruption shadow
    if (styleMode === 'minimal') {
      ctx.globalAlpha = 0.34;
      ctx.fillStyle = mixRgb([12, 12, 16], accentRgb, 0.08);
      ctx.fillRect(0, 0, width, height);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.arc(originX, originY, Math.max(1, holeR * 0.52), 0, Math.PI * 2, true);
    for (const l of OVERLAY_REVEAL_LOBES) {
      const dist = holeR * l.speedScale;
      const lr = Math.max(6, dist * l.radiusRatio);
      const lx = originX + Math.cos(l.angle) * dist * 0.72;
      const ly = originY + Math.sin(l.angle) * dist * 0.56;
      ctx.moveTo(lx + lr, ly);
      ctx.arc(lx, ly, lr, 0, Math.PI * 2, true);
    }
    ctx.clip('evenodd');

    const baseAlpha = theme === 'light' ? 0.36 : 0.44;
    ctx.globalAlpha = styleMode === 'minimal' ? baseAlpha * 0.85 : baseAlpha;
    ctx.fillStyle = mixRgb(settleVeilRgb, restingVeilRgb, 1);
    ctx.fillRect(0, 0, width, height);

    // Subtle accent rim tracing the corruption edge
    ctx.strokeStyle = normalized;
    ctx.globalAlpha = theme === 'light' ? 0.14 : 0.24;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(originX, originY, Math.max(1, holeR * 0.52), 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
    ctx.globalAlpha = 1;
  }, [accentColor, theme, styleMode]);

  useEffect(() => {
    paintMist();
  }, [paintMist]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => paintMist());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [paintMist]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 z-0 pointer-events-none w-full h-full"
    />
  );
}

interface StreamOverlayWidgetProps {
  state: StreamOverlayState;
  options: StreamOverlayOptions;
  isPreview?: boolean;
}

export function StreamOverlayWidget({ state, options, isPreview = false }: StreamOverlayWidgetProps) {
  const accentHex = normalizeHexColor(state.accentColor || '#e11d48');
  const accentRgb = useMemo(() => hexToRgb(accentHex), [accentHex]);
  const theme = state.theme === 'light' ? 'light' : 'dark';
  const isLight = theme === 'light';
  const hasTrack = Boolean(state.trackId && state.title);
  const hiddenForPause = !isPreview && options.hidePaused && (!hasTrack || !state.isPlaying);

  const pct =
    state.duration > 0
      ? Math.max(0, Math.min(100, (state.currentTime / state.duration) * 100))
      : 0;

  const surfaceStyle = useMemo(() => {
    if (options.style === 'minimal') {
      return {
        backgroundColor: 'transparent',
        borderColor: `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.22)`,
        boxShadow: 'none',
      };
    }

    if (isLight) {
      const base = mixRgb([248, 248, 252], accentRgb, 0.04);
      const alpha = options.style === 'solid' ? 0.98 : 0.78;
      return {
        backgroundColor: `rgba(${base[0]}, ${base[1]}, ${base[2]}, ${alpha})`,
        borderColor: `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.34)`,
      };
    }

    const base = mixRgb([14, 14, 18], accentRgb, 0.08);
    const alpha = options.style === 'solid' ? 0.96 : 0.72;
    return {
      backgroundColor: `rgba(${base[0]}, ${base[1]}, ${base[2]}, ${alpha})`,
      borderColor: `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.38)`,
    };
  }, [options.style, accentRgb, isLight]);

  const textShadow =
    options.style === 'minimal'
      ? '0 2px 10px rgba(0,0,0,0.92), 0 1px 3px rgba(0,0,0,0.95)'
      : isLight
      ? 'none'
      : '0 1px 3px rgba(0,0,0,0.5)';

  const primaryTextClass =
    options.style === 'minimal' || !isLight ? 'text-white' : 'text-zinc-900';
  const secondaryTextClass =
    options.style === 'minimal' || !isLight ? 'text-zinc-300/90' : 'text-zinc-600';

  const activeLyric = useMemo(() => {
    const lines = Array.isArray(state.lyrics) ? state.lyrics : [];
    if (lines.length === 0) return null;
    const t = state.currentTime + 0.15;
    for (let i = 0; i < lines.length; i++) {
      const nextTime = i < lines.length - 1 ? lines[i + 1].time : Number.POSITIVE_INFINITY;
      if (t >= lines[i].time && t < nextTime) {
        return lines[i]?.text || null;
      }
    }
    if (t < lines[0].time) return lines[0]?.text || null;
    return lines[lines.length - 1]?.text || null;
  }, [state.lyrics, state.currentTime]);

  const durationLabel = useMemo(() => {
    const dur = Number.isFinite(state.duration) && state.duration > 0 ? state.duration : 0;
    const cur = Number.isFinite(state.currentTime) && state.currentTime > 0 ? state.currentTime : 0;
    const clampedCur = dur > 0 ? Math.min(dur, cur) : cur;
    return `${formatTime(clampedCur)} / ${formatTime(dur)}`;
  }, [state.currentTime, state.duration]);

  return (
    <div
      className={`relative w-full max-w-[540px] rounded-none border overflow-hidden transition-opacity duration-300 ${
        options.style === 'glass'
          ? 'backdrop-blur-xl shadow-2xl'
          : options.style === 'solid'
          ? 'shadow-2xl'
          : ''
      } ${hiddenForPause ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
      style={surfaceStyle}
    >
      {/* Persistent Main-Screen Corruption Shadow Layer */}
      <CorruptionBarMistCanvas accentColor={accentHex} theme={theme} styleMode={options.style} />

      {/* Futuristic Square Corner Brackets */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 z-20 w-2 h-2 border-t-2 border-l-2"
        style={{ borderColor: accentHex }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 right-0 z-20 w-2 h-2 border-t-2 border-r-2"
        style={{ borderColor: accentHex }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 z-20 w-2 h-2 border-b-2 border-l-2"
        style={{ borderColor: accentHex }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 right-0 z-20 w-2 h-2 border-b-2 border-r-2"
        style={{ borderColor: accentHex }}
      />

      {/* Small Futuristic Slider Along the Top of the Bar */}
      {options.showSlider && (
        <div className="relative z-10 px-3 pt-2.5 pb-0.5">
          <div
            className={`relative h-[2px] w-full ${
              isLight && options.style !== 'minimal' ? 'bg-black/15' : 'bg-white/15'
            }`}
          >
            <div
              className="h-full transition-[width] duration-200 ease-linear"
              style={{
                width: `${pct}%`,
                backgroundColor: accentHex,
                boxShadow: `0 0 8px rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.75)`,
              }}
            />
            <span
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[7px] h-[7px] rounded-none transition-[left] duration-200 ease-linear"
              style={{
                left: `${pct}%`,
                backgroundColor: '#ffffff',
                border: `1.5px solid ${accentHex}`,
                boxShadow: `0 0 8px rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.9)`,
              }}
            />
          </div>
        </div>
      )}

      {/* Main Content Row */}
      <div
        className={`relative z-10 flex items-center gap-3 px-3 ${
          options.showSlider ? 'pt-2 pb-2.5' : 'py-2.5'
        }`}
      >
        {options.showArtwork && (
          <div
            className="relative w-11 h-11 rounded-none overflow-hidden bg-zinc-900/90 border shrink-0 flex items-center justify-center"
            style={{
              borderColor: `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.42)`,
            }}
          >
            {state.artwork ? (
              <img
                src={state.artwork}
                alt={state.album || state.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <Music2 size={18} className="text-zinc-500" />
            )}
            <span
              className="absolute bottom-0 right-0 w-1.5 h-1.5"
              style={{
                backgroundColor: state.isPlaying ? accentHex : 'rgba(161,161,170,0.55)',
              }}
            />
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2 min-w-0">
            <p
              className={`font-display text-[13.5px] font-bold truncate leading-tight tracking-tight ${primaryTextClass}`}
              style={{ textShadow }}
            >
              {hasTrack ? state.title : 'Nothing playing'}
            </p>
            {hasTrack && (
              <span
                className={`shrink-0 font-mono tabular-nums text-[10.5px] font-medium leading-none ${
                  options.style === 'minimal' || !isLight ? 'text-zinc-300/80' : 'text-zinc-500'
                }`}
                style={{ textShadow }}
              >
                {durationLabel}
              </span>
            )}
          </div>
          <p
            className={`text-[11.5px] truncate mt-0.5 leading-tight ${secondaryTextClass}`}
            style={{ textShadow }}
          >
            {hasTrack ? state.artist || 'YouTube Music' : 'Waiting for playback...'}
          </p>
        </div>

        {/* Small Lyrics Bar on the Right */}
        {options.showLyrics ? (
          <div
            className={`w-[42%] max-w-[220px] shrink-0 border px-2.5 py-1.5 rounded-none relative ${
              isLight && options.style !== 'minimal' ? 'bg-black/[0.04]' : 'bg-black/25'
            }`}
            style={{
              borderColor: `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.28)`,
              borderLeftWidth: '2px',
              borderLeftColor: accentHex,
            }}
          >
            <div className="flex items-center justify-between gap-2 mb-0.5">
              <span
                className="font-mono text-[8.5px] font-semibold uppercase tracking-[0.14em]"
                style={{ color: accentHex }}
              >
                Lyrics
              </span>
              <div
                aria-hidden="true"
                className="flex items-end gap-[2px] h-2.5 opacity-85"
              >
                <span
                  className="w-[1.5px] transition-all duration-300"
                  style={{
                    height: state.isPlaying ? '7px' : '3px',
                    backgroundColor: accentHex,
                  }}
                />
                <span
                  className="w-[1.5px] transition-all duration-300"
                  style={{
                    height: state.isPlaying ? '10px' : '5px',
                    backgroundColor: accentHex,
                  }}
                />
                <span
                  className="w-[1.5px] transition-all duration-300"
                  style={{
                    height: state.isPlaying ? '5px' : '3px',
                    backgroundColor: accentHex,
                  }}
                />
              </div>
            </div>
            <p
              className={`text-[11px] font-medium leading-[1.25] line-clamp-2 ${
                activeLyric
                  ? primaryTextClass
                  : options.style === 'minimal' || !isLight
                  ? 'text-zinc-400/75 italic'
                  : 'text-zinc-500 italic'
              }`}
              style={{ textShadow }}
            >
              {hasTrack
                ? activeLyric || 'Instrumental / No synced lyrics'
                : 'Waiting for lyrics...'}
            </p>
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="shrink-0 flex items-end gap-[2px] h-3.5 pr-0.5 opacity-85"
          >
            <span
              className="w-[2px] transition-all duration-300"
              style={{
                height: state.isPlaying ? '10px' : '4px',
                backgroundColor: accentHex,
              }}
            />
            <span
              className="w-[2px] transition-all duration-300"
              style={{
                height: state.isPlaying ? '14px' : '6px',
                backgroundColor: accentHex,
              }}
            />
            <span
              className="w-[2px] transition-all duration-300"
              style={{
                height: state.isPlaying ? '7px' : '4px',
                backgroundColor: accentHex,
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

interface StreamOverlayModalProps {
  open: boolean;
  onClose: () => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  trackDuration: number;
  accentColor: string;
  theme: 'dark' | 'light';
}

const STREAM_PREFS_KEY = 'ytm_win11_stream_overlay_prefs';

function loadStreamPrefs(): StreamOverlayOptions {
  try {
    const raw = localStorage.getItem(STREAM_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StreamOverlayOptions> & { showBar?: boolean };
      return {
        style: parsed.style === 'solid' || parsed.style === 'minimal' ? parsed.style : 'glass',
        hidePaused: typeof parsed.hidePaused === 'boolean' ? parsed.hidePaused : true,
        showArtwork: typeof parsed.showArtwork === 'boolean' ? parsed.showArtwork : true,
        showSlider:
          typeof parsed.showSlider === 'boolean'
            ? parsed.showSlider
            : typeof parsed.showBar === 'boolean'
            ? parsed.showBar
            : true,
        showLyrics: typeof parsed.showLyrics === 'boolean' ? parsed.showLyrics : true,
      };
    }
  } catch {
    // ignore
  }
  return {
    style: 'glass',
    hidePaused: true,
    showArtwork: true,
    showSlider: true,
    showLyrics: true,
  };
}

export function StreamOverlayModal({
  open,
  onClose,
  currentTrack,
  isPlaying,
  currentTime,
  trackDuration,
  accentColor,
  theme,
}: StreamOverlayModalProps) {
  const [options, setOptions] = useState<StreamOverlayOptions>(() => loadStreamPrefs());
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STREAM_PREFS_KEY, JSON.stringify(options));
    } catch {
      // ignore
    }
  }, [options]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const browserSourceUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
    const params = new URLSearchParams({
      mode: 'stream-overlay',
      style: options.style,
      hidePaused: options.hidePaused ? '1' : '0',
      artwork: options.showArtwork ? '1' : '0',
      slider: options.showSlider ? '1' : '0',
      lyrics: options.showLyrics ? '1' : '0',
    });
    return `${origin}/?${params.toString()}`;
  }, [options]);

  if (!open) return null;

  const previewLyrics: LyricLine[] =
    currentTrack && currentTrack.lyrics.length > 0
      ? currentTrack.lyrics
      : [{ time: 0, text: 'Waiting on a car, waiting for a ride in the dark' }];

  const previewState: StreamOverlayState = {
    trackId: currentTrack?.id ?? 'preview-track',
    title: currentTrack?.title ?? 'Midnight City',
    artist: currentTrack?.artist ?? 'M83',
    album: currentTrack?.album ?? 'YouTube Music',
    artwork: currentTrack?.artwork ?? '',
    isPlaying,
    currentTime: currentTrack ? currentTime : 78,
    duration: trackDuration > 0 ? trackDuration : currentTrack?.duration ?? 243,
    accentColor,
    theme,
    lyrics: previewLyrics,
    updatedAt: Date.now(),
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(browserSourceUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // fallback select input
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#222226] p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Streamlabs & OBS Browser Source"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
              <Cast size={18} />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white">
                Streamlabs &amp; OBS Browser Source
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Square futuristic overlay with persistent corruption mist and top progress slider.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Streamlabs Browser Source dialog"
            className="w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
          >
            <X size={16} />
          </button>
        </div>

        {/* Live Transparent Preview */}
        <div
          className="rounded-lg border border-black/10 dark:border-white/10 p-4 flex items-center justify-center"
          style={{
            backgroundImage:
              'linear-gradient(45deg, #1b1b20 25%, #141418 25%, #141418 50%, #1b1b20 50%, #1b1b20 75%, #141418 75%, #141418 100%)',
            backgroundSize: '20px 20px',
          }}
        >
          <StreamOverlayWidget state={previewState} options={options} isPreview />
        </div>

        {/* Copyable Browser Source URL */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 flex items-center justify-between">
            <span>Browser Source URL</span>
            <span className="text-[11px] font-normal text-zinc-500 dark:text-zinc-400">
              Paste into Streamlabs → Add Source → Browser Source
            </span>
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={browserSourceUrl}
              onClick={(e) => (e.target as HTMLInputElement).select()}
              aria-label="Streamlabs browser source URL"
              className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-black/10 dark:border-white/15 bg-zinc-50 dark:bg-[#161619] text-xs font-mono text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-rose-500"
            />
            <button
              type="button"
              onClick={() => void handleCopy()}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 ${
                copied
                  ? 'bg-emerald-600 text-white'
                  : 'bg-rose-600 hover:bg-rose-500 text-white'
              }`}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? 'Copied!' : 'Copy Link'}</span>
            </button>
          </div>
        </div>

        {/* Appearance & Behavior Toggles */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
              <Sparkles size={13} className="text-zinc-400" />
              <span>Overlay Style</span>
            </span>
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.06] border border-black/5 dark:border-white/10">
              {(
                [
                  { id: 'glass', label: 'Glass' },
                  { id: 'solid', label: 'Solid' },
                  { id: 'minimal', label: 'Minimal' },
                ] as Array<{ id: StreamOverlayStyle; label: string }>
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setOptions((prev) => ({ ...prev, style: preset.id }))}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    options.style === preset.id
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => setOptions((prev) => ({ ...prev, hidePaused: !prev.hidePaused }))}
              className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                options.hidePaused
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                  : 'border-black/10 dark:border-white/10 text-zinc-600 dark:text-zinc-400 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
              }`}
            >
              <span>Hide paused</span>
              {options.hidePaused ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>

            <button
              type="button"
              onClick={() => setOptions((prev) => ({ ...prev, showArtwork: !prev.showArtwork }))}
              className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                options.showArtwork
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                  : 'border-black/10 dark:border-white/10 text-zinc-600 dark:text-zinc-400 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
              }`}
            >
              <span>Artwork</span>
              <span className="text-[10px] font-semibold">{options.showArtwork ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={() => setOptions((prev) => ({ ...prev, showSlider: !prev.showSlider }))}
              className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                options.showSlider
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                  : 'border-black/10 dark:border-white/10 text-zinc-600 dark:text-zinc-400 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
              }`}
            >
              <span>Top slider</span>
              <span className="text-[10px] font-semibold">{options.showSlider ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={() => setOptions((prev) => ({ ...prev, showLyrics: !prev.showLyrics }))}
              className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                options.showLyrics
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                  : 'border-black/10 dark:border-white/10 text-zinc-600 dark:text-zinc-400 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
              }`}
            >
              <span>Lyrics bar</span>
              <span className="text-[10px] font-semibold">{options.showLyrics ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>

        {/* Streamlabs Recommended Settings */}
        <div className="rounded-lg border border-black/10 dark:border-white/10 bg-zinc-50 dark:bg-[#19191d] p-3 text-xs text-zinc-600 dark:text-zinc-400 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-zinc-800 dark:text-zinc-200">
              Recommended Streamlabs Browser Source Settings
            </span>
            <a
              href={browserSourceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline"
            >
              <span>Test in tab</span>
              <ExternalLink size={11} />
            </a>
          </div>
          <div className="grid grid-cols-3 gap-2 text-[11px] pt-0.5">
            <div>
              <span className="text-zinc-400 dark:text-zinc-500 block">Width</span>
              <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">560 px</span>
            </div>
            <div>
              <span className="text-zinc-400 dark:text-zinc-500 block">Height</span>
              <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">94 px</span>
            </div>
            <div>
              <span className="text-zinc-400 dark:text-zinc-500 block">FPS</span>
              <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">30 fps</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function StreamOverlayPage() {
  const options: StreamOverlayOptions = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const styleParam = params.get('style');
    const sliderParam = params.get('slider') ?? params.get('bar');
    return {
      style: styleParam === 'solid' || styleParam === 'minimal' ? styleParam : 'glass',
      hidePaused: params.get('hidePaused') !== '0',
      showArtwork: params.get('artwork') !== '0',
      showSlider: sliderParam !== '0',
      showLyrics: params.get('lyrics') !== '0',
    };
  }, []);

  const [snapshot, setSnapshot] = useState<StreamOverlayState>({
    trackId: null,
    title: '',
    artist: '',
    album: '',
    artwork: '',
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    accentColor: '#e11d48',
    theme: 'dark',
    lyrics: [],
    updatedAt: Date.now(),
  });
  const [displayTime, setDisplayTime] = useState(0);

  useEffect(() => {
    document.documentElement.classList.add('lyrics-overlay-mode');
    let closed = false;

    const applySnapshot = (next: StreamOverlayState) => {
      if (!next || typeof next !== 'object') return;
      setSnapshot({ ...next, updatedAt: Date.now() });
      setDisplayTime(next.currentTime || 0);
    };

    const fetchInitial = () => {
      fetch('/api/stream-overlay')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!closed && data) applySnapshot(data as StreamOverlayState);
        })
        .catch(() => {});
    };

    fetchInitial();

    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      es = new EventSource('/api/stream-overlay/events');
      es.onmessage = (e) => {
        try {
          const parsed = JSON.parse(e.data) as StreamOverlayState;
          if (!closed) applySnapshot(parsed);
        } catch {
          // ignore
        }
      };
    }

    const fallbackPoll = window.setInterval(fetchInitial, 3000);

    return () => {
      closed = true;
      document.documentElement.classList.remove('lyrics-overlay-mode');
      es?.close();
      clearInterval(fallbackPoll);
    };
  }, []);

  useEffect(() => {
    if (!snapshot.isPlaying || snapshot.duration <= 0) {
      setDisplayTime(snapshot.currentTime);
      return;
    }
    const tick = window.setInterval(() => {
      const elapsed = Math.max(0, (Date.now() - snapshot.updatedAt) / 1000);
      setDisplayTime(Math.min(snapshot.duration, snapshot.currentTime + elapsed));
    }, 200);
    return () => clearInterval(tick);
  }, [snapshot]);

  return (
    <div className="w-screen h-screen bg-transparent p-2 flex items-center justify-start overflow-hidden">
      <StreamOverlayWidget
        state={{ ...snapshot, currentTime: displayTime }}
        options={options}
      />
    </div>
  );
}

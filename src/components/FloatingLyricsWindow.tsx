import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  GripHorizontal,
  Lock,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Unlock,
  X,
} from 'lucide-react';
import { LyricLine } from '../types/music';
import { hexToRgb, mixRgb } from '../utils/accentColor';

export interface LyricsSyncPayload {
  trackId: string | null;
  title: string;
  artist: string;
  artwork: string;
  lyrics: LyricLine[];
  currentTime: number;
  isPlaying: boolean;
  isLoadingLyrics: boolean;
  theme: 'dark' | 'light';
  accentColor: string;
  opacity: number;
  locked: boolean;
}

export type LyricsOverlayAction =
  | { type: 'toggle-play' }
  | { type: 'seek'; time: number }
  | { type: 'set-opacity'; opacity: number }
  | { type: 'set-locked'; locked: boolean }
  | { type: 'retry-lyrics' }
  | { type: 'request-sync' }
  | { type: 'close' };

export const LYRICS_BROADCAST_CHANNEL = 'ytm-win11-lyrics-sync';

const STORAGE_POS_KEY = 'ytm_win11_lyrics_overlay_rect';

interface OverlayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function loadOverlayRect(): OverlayRect {
  try {
    const raw = localStorage.getItem(STORAGE_POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OverlayRect>;
      if (
        typeof parsed.x === 'number' &&
        typeof parsed.y === 'number' &&
        typeof parsed.width === 'number' &&
        typeof parsed.height === 'number'
      ) {
        return {
          x: Math.max(12, Math.min(window.innerWidth - 220, parsed.x)),
          y: Math.max(12, Math.min(window.innerHeight - 120, parsed.y)),
          width: Math.max(300, Math.min(760, parsed.width)),
          height: Math.max(150, Math.min(540, parsed.height)),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  const width = 460;
  const height = 220;
  const x = typeof window !== 'undefined' ? Math.max(16, Math.round((window.innerWidth - width) / 2)) : 80;
  const y = typeof window !== 'undefined' ? Math.max(68, window.innerHeight - height - 110) : 80;
  return { x, y, width, height };
}

interface FloatingLyricsCardProps {
  state: LyricsSyncPayload;
  isElectronWindow?: boolean;
  isPipWindow?: boolean;
  canPopOutPip?: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onOpacityChange: (opacity: number) => void;
  onToggleLocked: () => void;
  onRetryLyrics: () => void;
  onClose: () => void;
  onPopOutPip?: () => void;
  onHeaderPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResizePointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
}

export function FloatingLyricsCard({
  state,
  isElectronWindow = false,
  isPipWindow = false,
  canPopOutPip = false,
  onTogglePlay,
  onSeek,
  onOpacityChange,
  onToggleLocked,
  onRetryLyrics,
  onClose,
  onPopOutPip,
  onHeaderPointerDown,
  onResizePointerDown,
}: FloatingLyricsCardProps) {
  const activeRef = useRef<HTMLButtonElement>(null);

  const activeIndex = useMemo(() => {
    const lines = state.lyrics;
    if (lines.length === 0) return -1;
    const t = state.currentTime + 0.15;
    for (let i = 0; i < lines.length; i++) {
      const nextTime = i < lines.length - 1 ? lines[i + 1].time : Number.POSITIVE_INFINITY;
      if (t >= lines[i].time && t < nextTime) {
        return i;
      }
    }
    if (t < lines[0].time) return 0;
    return lines.length - 1;
  }, [state.lyrics, state.currentTime]);

  useEffect(() => {
    if (activeRef.current) {
      activeRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeIndex, state.trackId]);

  const accentRgb = useMemo(() => hexToRgb(state.accentColor || '#e11d48'), [state.accentColor]);
  const clampedOpacity = Math.max(
    0,
    Math.min(1, Number.isFinite(state.opacity) ? state.opacity : 0.55)
  );
  const useLightCardText = state.theme === 'dark' || clampedOpacity < 0.35;

  const surfaceBg = useMemo(() => {
    if (clampedOpacity <= 0.005) {
      return 'transparent';
    }
    const baseRgb: [number, number, number] =
      state.theme === 'light' ? [248, 249, 252] : [18, 18, 24];
    const tinted = mixRgb(baseRgb, accentRgb, state.theme === 'light' ? 0.1 : 0.14);
    return `rgba(${tinted[0]}, ${tinted[1]}, ${tinted[2]}, ${clampedOpacity.toFixed(3)})`;
  }, [state.theme, accentRgb, clampedOpacity]);

  const blurPx =
    !isElectronWindow && !isPipWindow && clampedOpacity > 0.02
      ? Math.round(clampedOpacity * 16)
      : 0;

  const accentHex = state.accentColor || '#e11d48';
  const showGlassBorder = !state.locked && clampedOpacity > 0.03;

  const textShadowStyle = useLightCardText
    ? '0 2px 10px rgba(0, 0, 0, 0.88), 0 1px 2px rgba(0, 0, 0, 0.95)'
    : '0 1px 3px rgba(255, 255, 255, 0.6)';

  const opacityPct = Math.round(clampedOpacity * 100);

  return (
    <div
      className={`relative w-full h-full flex flex-col rounded-2xl overflow-hidden transition-[border-color,box-shadow] duration-150 ${
        state.locked
          ? 'pointer-events-none select-none border border-transparent'
          : showGlassBorder
            ? state.theme === 'light'
              ? 'border border-black/15 shadow-2xl'
              : 'border border-white/15 shadow-2xl'
            : 'border border-dashed border-white/25'
      }`}
      style={{
        backgroundColor: surfaceBg,
        backdropFilter: blurPx > 0 ? `blur(${blurPx}px)` : 'none',
        WebkitBackdropFilter: blurPx > 0 ? `blur(${blurPx}px)` : 'none',
      }}
    >
      {/* Top Toolbar (Hidden when locked except discreet unlock button) */}
      {state.locked ? (
        <div
          className="absolute top-2 right-2 z-20 pointer-events-auto app-no-drag"
          onMouseEnter={() => {
            if (isElectronWindow) {
              window.ytmDesktop?.setLyricsOverlayInteractive?.(true);
            }
          }}
          onMouseLeave={() => {
            if (isElectronWindow) {
              window.ytmDesktop?.setLyricsOverlayInteractive?.(false);
            }
          }}
        >
          <button
            type="button"
            onClick={onToggleLocked}
            title="Unlock lyrics overlay"
            aria-label="Unlock lyrics overlay"
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-black/55 hover:bg-black/80 text-white/85 hover:text-white border border-white/15 text-[11px] font-medium opacity-45 hover:opacity-100 transition-opacity shadow-md backdrop-blur-sm"
          >
            <Lock size={11} />
            <span>Unlock</span>
          </button>
        </div>
      ) : (
        <div
          onPointerDown={onHeaderPointerDown}
          className={`flex items-center justify-between gap-2 px-3 py-2 shrink-0 border-b ${
            state.theme === 'light' && clampedOpacity >= 0.35
              ? 'border-black/10 bg-black/[0.04] text-zinc-900'
              : 'border-white/12 bg-black/35 text-white'
          } ${isElectronWindow ? 'app-drag-region' : isPipWindow ? '' : 'cursor-grab active:cursor-grabbing'}`}
        >
          {/* Left: Drag Handle + Track Title */}
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <GripHorizontal size={14} className="opacity-65 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold truncate leading-tight">
                {state.title || 'Lyrics Overlay'}
              </p>
              {state.artist && (
                <p className="text-[10.5px] opacity-70 truncate leading-tight">{state.artist}</p>
              )}
            </div>
          </div>

          {/* Right: Play/Pause + Opacity Slider + PiP + Lock + Close */}
          <div
            className="flex items-center gap-1.5 shrink-0 app-no-drag"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            <div
              className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-black/25 border border-white/10 app-no-drag"
              title={`Background opacity: ${opacityPct}%`}
            >
              <span className="text-[10px] font-mono tabular-nums text-white/80 w-7 text-right">
                {opacityPct}%
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={opacityPct}
                onInput={(e) => onOpacityChange(Number(e.currentTarget.value) / 100)}
                onChange={(e) => onOpacityChange(Number(e.currentTarget.value) / 100)}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                aria-label="Lyrics background opacity"
                className="w-16 h-1 accent-rose-500 cursor-pointer app-no-drag"
              />
            </div>

            {state.trackId && (
              <button
                type="button"
                onClick={onTogglePlay}
                onPointerDown={(e) => e.stopPropagation()}
                title={state.isPlaying ? 'Pause' : 'Play'}
                aria-label={state.isPlaying ? 'Pause' : 'Play'}
                className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-white/15 transition-colors"
              >
                {state.isPlaying ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
              </button>
            )}

            {canPopOutPip && onPopOutPip && (
              <button
                type="button"
                onClick={onPopOutPip}
                onPointerDown={(e) => e.stopPropagation()}
                title="Pop out above all desktop apps (Picture-in-Picture)"
                aria-label="Pop out above all desktop apps"
                className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-white/15 transition-colors"
              >
                <PictureInPicture2 size={12} />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleLocked}
              onPointerDown={(e) => e.stopPropagation()}
              title="Lock overlay (click-through mode)"
              aria-label="Lock lyrics overlay"
              className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-white/15 transition-colors"
            >
              <Unlock size={12} />
            </button>

            <button
              type="button"
              onClick={onClose}
              onPointerDown={(e) => e.stopPropagation()}
              title="Close lyrics window"
              aria-label="Close lyrics window"
              className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-rose-500/80 hover:text-white transition-colors"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Synced Lyrics Body */}
      <div
        className={`flex-1 px-4 py-3 flex flex-col justify-start gap-1.5 ${
          state.locked ? 'overflow-y-auto hide-scrollbar' : 'overflow-y-auto'
        }`}
      >
        {!state.trackId ? (
          <div className="my-auto text-center py-4">
            <p
              className={`text-sm font-medium ${useLightCardText ? 'text-white/80' : 'text-zinc-700'}`}
              style={{ textShadow: textShadowStyle }}
            >
              Play any song to view live synced lyrics
            </p>
          </div>
        ) : state.isLoadingLyrics ? (
          <div className="my-auto space-y-2.5 py-2">
            <div className="h-4 w-3/4 mx-auto rounded bg-white/15 animate-pulse" />
            <div className="h-5 w-4/5 mx-auto rounded bg-white/25 animate-pulse" />
            <div className="h-4 w-2/3 mx-auto rounded bg-white/15 animate-pulse" />
          </div>
        ) : state.lyrics.length === 0 ? (
          <div className="my-auto text-center space-y-2.5 py-3">
            <p
              className={`text-sm font-medium ${useLightCardText ? 'text-white/85' : 'text-zinc-800'}`}
              style={{ textShadow: textShadowStyle }}
            >
              No synced lyrics found for this track.
            </p>
            {!state.locked && (
              <button
                type="button"
                onClick={onRetryLyrics}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium bg-white/15 hover:bg-white/25 text-white border border-white/15 transition-colors"
              >
                <RefreshCw size={11} />
                <span>Retry search</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-1.5 py-2">
            {state.lyrics.map((line, i) => {
              const isCurrent = i === activeIndex;
              const isNear = Math.abs(i - activeIndex) <= 1;
              return (
                <button
                  key={`${line.time}-${i}`}
                  ref={isCurrent ? activeRef : undefined}
                  type="button"
                  disabled={state.locked}
                  onClick={() => !state.locked && onSeek(line.time)}
                  className={`block w-full text-center px-2.5 py-1 rounded-lg transition-all duration-200 ${
                    state.locked ? 'cursor-default' : 'cursor-pointer hover:bg-white/10'
                  } ${
                    isCurrent
                      ? 'font-display text-[19px] sm:text-[21px] font-bold leading-snug scale-[1.02]'
                      : isNear
                        ? 'text-sm font-medium opacity-75 leading-snug'
                        : 'text-[13px] opacity-45 leading-snug'
                  }`}
                  style={{
                    color: isCurrent
                      ? useLightCardText
                        ? '#ffffff'
                        : '#09090b'
                      : useLightCardText
                        ? '#e4e4e7'
                        : '#27272a',
                    textShadow: isCurrent
                      ? `${textShadowStyle}, 0 0 18px ${accentHex}66`
                      : textShadowStyle,
                  }}
                >
                  {line.text}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Resize Handle (Web Floating Mode, when unlocked) */}
      {!isElectronWindow && !isPipWindow && !state.locked && onResizePointerDown && (
        <div
          onPointerDown={onResizePointerDown}
          title="Drag to resize"
          className="absolute bottom-1 right-1 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 opacity-55 hover:opacity-100"
        >
          <span className="w-2.5 h-2.5 border-r-2 border-b-2 border-white/75 rounded-br-[2px]" />
        </div>
      )}
    </div>
  );
}

interface InAppFloatingLyricsProps {
  state: LyricsSyncPayload;
  onAction: (action: LyricsOverlayAction) => void;
}

export function InAppFloatingLyrics({ state, onAction }: InAppFloatingLyricsProps) {
  const [rect, setRect] = useState<OverlayRect>(() => loadOverlayRect());
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const dragSessionRef = useRef<{
    mode: 'drag' | 'resize';
    startX: number;
    startY: number;
    origRect: OverlayRect;
  } | null>(null);

  const canPopOutPip =
    typeof window !== 'undefined' &&
    Boolean(window.documentPictureInPicture?.requestWindow) &&
    window.self === window.top;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_POS_KEY, JSON.stringify(rect));
    } catch {
      // ignore
    }
  }, [rect]);

  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;
      const dx = e.clientX - session.startX;
      const dy = e.clientY - session.startY;
      if (session.mode === 'drag') {
        const nextX = Math.max(8, Math.min(window.innerWidth - session.origRect.width - 8, session.origRect.x + dx));
        const nextY = Math.max(8, Math.min(window.innerHeight - session.origRect.height - 8, session.origRect.y + dy));
        setRect((prev) => ({ ...prev, x: nextX, y: nextY }));
      } else {
        const nextW = Math.max(300, Math.min(window.innerWidth - session.origRect.x - 8, session.origRect.width + dx));
        const nextH = Math.max(150, Math.min(window.innerHeight - session.origRect.y - 8, session.origRect.height + dy));
        setRect((prev) => ({ ...prev, width: nextW, height: nextH }));
      }
    };
    const handleUp = () => {
      dragSessionRef.current = null;
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (pipWindow && !pipWindow.closed) {
        pipWindow.close();
      }
    };
  }, [pipWindow]);

  const handleOpenPip = useCallback(async () => {
    if (!window.documentPictureInPicture?.requestWindow) return;
    try {
      const pip = await window.documentPictureInPicture.requestWindow({
        width: rect.width,
        height: rect.height,
      });
      for (const node of Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))) {
        pip.document.head.appendChild(node.cloneNode(true));
      }
      pip.document.documentElement.className = `${document.documentElement.className} lyrics-overlay-mode`;
      pip.document.body.style.margin = '0';
      pip.document.body.style.background = 'transparent';
      pip.document.body.style.height = '100vh';
      pip.document.body.style.overflow = 'hidden';

      const mount = pip.document.createElement('div');
      mount.style.width = '100%';
      mount.style.height = '100%';
      pip.document.body.appendChild(mount);

      pip.addEventListener('pagehide', () => {
        setPipWindow(null);
      });
      setPipWindow(pip);
    } catch {
      // fallback stays in-app
    }
  }, [rect.width, rect.height]);

  if (pipWindow && !pipWindow.closed && pipWindow.document.body.firstElementChild) {
    return createPortal(
      <FloatingLyricsCard
        state={state}
        isPipWindow
        onTogglePlay={() => onAction({ type: 'toggle-play' })}
        onSeek={(time) => onAction({ type: 'seek', time })}
        onOpacityChange={(opacity) => onAction({ type: 'set-opacity', opacity })}
        onToggleLocked={() => onAction({ type: 'set-locked', locked: !state.locked })}
        onRetryLyrics={() => onAction({ type: 'retry-lyrics' })}
        onClose={() => {
          pipWindow.close();
          setPipWindow(null);
          onAction({ type: 'close' });
        }}
      />,
      pipWindow.document.body.firstElementChild
    );
  }

  return (
    <div
      className={`fixed z-[200] ${state.locked ? 'pointer-events-none' : ''}`}
      style={{
        left: `${rect.x}px`,
        top: `${rect.y}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      }}
    >
      <FloatingLyricsCard
        state={state}
        canPopOutPip={canPopOutPip}
        onPopOutPip={handleOpenPip}
        onTogglePlay={() => onAction({ type: 'toggle-play' })}
        onSeek={(time) => onAction({ type: 'seek', time })}
        onOpacityChange={(opacity) => onAction({ type: 'set-opacity', opacity })}
        onToggleLocked={() => onAction({ type: 'set-locked', locked: !state.locked })}
        onRetryLyrics={() => onAction({ type: 'retry-lyrics' })}
        onClose={() => onAction({ type: 'close' })}
        onHeaderPointerDown={(e) => {
          if (state.locked) return;
          if ((e.target as HTMLElement).closest('button, input')) return;
          dragSessionRef.current = {
            mode: 'drag',
            startX: e.clientX,
            startY: e.clientY,
            origRect: rect,
          };
        }}
        onResizePointerDown={(e) => {
          if (state.locked) return;
          e.stopPropagation();
          dragSessionRef.current = {
            mode: 'resize',
            startX: e.clientX,
            startY: e.clientY,
            origRect: rect,
          };
        }}
      />
    </div>
  );
}

const DEFAULT_OVERLAY_STATE: LyricsSyncPayload = {
  trackId: null,
  title: 'Lyrics Overlay',
  artist: '',
  artwork: '',
  lyrics: [],
  currentTime: 0,
  isPlaying: false,
  isLoadingLyrics: false,
  theme: 'dark',
  accentColor: '#e11d48',
  opacity: 0.55,
  locked: false,
};

export function ElectronLyricsOverlayApp() {
  const [state, setState] = useState<LyricsSyncPayload>(DEFAULT_OVERLAY_STATE);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const lastLocalOpacityAtRef = useRef(0);
  const lastLocalLockAtRef = useRef(0);

  const emitAction = useCallback((action: LyricsOverlayAction) => {
    window.ytmDesktop?.sendLyricsAction?.(action);
    try {
      channelRef.current?.postMessage({ kind: 'action', action });
    } catch {
      // ignore
    }
  }, []);

  const applyIncomingState = useCallback((incoming: LyricsSyncPayload) => {
    const now = Date.now();
    setState((prev) => ({
      ...incoming,
      opacity: now - lastLocalOpacityAtRef.current < 650 ? prev.opacity : incoming.opacity,
      locked: now - lastLocalLockAtRef.current < 650 ? prev.locked : incoming.locked,
    }));
  }, []);

  useEffect(() => {
    document.documentElement.classList.add('lyrics-overlay-mode');
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    const channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(LYRICS_BROADCAST_CHANNEL) : null;
    channelRef.current = channel;

    if (channel) {
      channel.onmessage = (event) => {
        const msg = event.data as { kind?: string; payload?: LyricsSyncPayload } | undefined;
        if (msg?.kind === 'state' && msg.payload) {
          applyIncomingState(msg.payload);
        }
      };
    }

    const unsubIpc = window.ytmDesktop?.onLyricsState?.((payload: LyricsSyncPayload) => {
      if (payload) applyIncomingState(payload);
    });

    emitAction({ type: 'request-sync' });

    return () => {
      document.documentElement.classList.remove('lyrics-overlay-mode');
      document.documentElement.style.background = '';
      document.body.style.background = '';
      unsubIpc?.();
      channel?.close();
      channelRef.current = null;
    };
  }, [emitAction, applyIncomingState]);

  return (
    <div className="w-screen h-screen bg-transparent overflow-hidden p-1">
      <FloatingLyricsCard
        state={state}
        isElectronWindow
        onTogglePlay={() => emitAction({ type: 'toggle-play' })}
        onSeek={(time) => emitAction({ type: 'seek', time })}
        onOpacityChange={(opacity) => {
          lastLocalOpacityAtRef.current = Date.now();
          setState((prev) => ({ ...prev, opacity }));
          emitAction({ type: 'set-opacity', opacity });
        }}
        onToggleLocked={() => {
          lastLocalLockAtRef.current = Date.now();
          const nextLocked = !state.locked;
          setState((prev) => ({ ...prev, locked: nextLocked }));
          window.ytmDesktop?.setLyricsOverlayLocked?.(nextLocked);
          emitAction({ type: 'set-locked', locked: nextLocked });
        }}
        onRetryLyrics={() => emitAction({ type: 'retry-lyrics' })}
        onClose={() => {
          emitAction({ type: 'close' });
          window.ytmDesktop?.closeLyricsOverlay?.();
          window.close();
        }}
      />
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';

interface YTPlayerInstance {
  loadVideoById: (videoId: string, startSeconds?: number) => void;
  cueVideoById: (videoId: string, startSeconds?: number) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTGlobal {
  Player: new (
    element: HTMLElement | string,
    options: {
      videoId?: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: { target: YTPlayerInstance }) => void;
        onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
        onError?: (e: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YouTubePlayerBridgeProps {
  videoId: string | null;
  isPlaying: boolean;
  volume: number;
  muted: boolean;
  crossfadeSeconds: number;
  seekTarget: { time: number; nonce: number } | null;
  initialResumeTime?: number;
  visible: boolean;
  onTimeUpdate: (time: number, duration: number) => void;
  onStateSync: (playing: boolean) => void;
  onEnded: () => void;
  onError?: () => void;
}

let ytApiPromise: Promise<YTGlobal> | null = null;

function loadYouTubeIframeAPI(): Promise<YTGlobal> {
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (!ytApiPromise) {
    ytApiPromise = new Promise((resolve) => {
      const prevCallback = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (prevCallback) prevCallback();
        if (window.YT) resolve(window.YT);
      };
      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        tag.async = true;
        document.head.appendChild(tag);
      }
    });
  }
  return ytApiPromise;
}

type SlotIndex = 0 | 1;

export function YouTubePlayerBridge({
  videoId,
  isPlaying,
  volume,
  muted,
  crossfadeSeconds,
  seekTarget,
  initialResumeTime = 0,
  visible,
  onTimeUpdate,
  onStateSync,
  onEnded,
  onError,
}: YouTubePlayerBridgeProps) {
  const slotContainerRefs = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const playersRef = useRef<[YTPlayerInstance | null, YTPlayerInstance | null]>([null, null]);
  const readyRef = useRef<[boolean, boolean]>([false, false]);
  const slotVideoIdRef = useRef<[string | null, string | null]>([null, null]);
  const slotShouldPlayRef = useRef<[boolean, boolean]>([false, false]);
  const slotCreationInFlightRef = useRef<[boolean, boolean]>([false, false]);
  const initialResumeRef = useRef<number>(initialResumeTime > 1 ? Math.floor(initialResumeTime) : 0);

  const activeSlotRef = useRef<SlotIndex>(0);
  const [activeSlot, setActiveSlot] = useState<SlotIndex>(0);

  const awaitingPlayForVideoRef = useRef<string | null>(null);
  const transitionGuardUntilRef = useRef<number>(0);
  const skipPlayPauseEffectRef = useRef<boolean>(false);

  // Active crossfade interval & slot scaling
  const fadeIntervalRef = useRef<number | null>(null);
  const fadeMultipliersRef = useRef<[number, number]>([1, 1]);

  const callbacksRef = useRef({ onTimeUpdate, onStateSync, onEnded, onError });
  callbacksRef.current = { onTimeUpdate, onStateSync, onEnded, onError };

  const desiredStateRef = useRef({ videoId, isPlaying, volume, muted, crossfadeSeconds });
  desiredStateRef.current = { videoId, isPlaying, volume, muted, crossfadeSeconds };

  const applyEffectiveVolume = (slot: SlotIndex) => {
    const p = playersRef.current[slot];
    if (!p || !readyRef.current[slot]) return;
    const { volume: vol, muted: isMuted } = desiredStateRef.current;
    const mult = fadeMultipliersRef.current[slot];
    try {
      if (isMuted) {
        p.mute();
      } else {
        p.unMute();
      }
      p.setVolume(Math.max(0, Math.min(100, Math.round(vol * 100 * mult))));
    } catch {
      // ignore
    }
  };

  const clearCrossfade = () => {
    if (fadeIntervalRef.current !== null) {
      clearInterval(fadeIntervalRef.current);
      fadeIntervalRef.current = null;
    }
    fadeMultipliersRef.current = [1, 1];
  };

  const createSlotPlayer = (slot: SlotIndex, initialVideoId: string) => {
    if (playersRef.current[slot] || slotCreationInFlightRef.current[slot]) return;
    slotCreationInFlightRef.current[slot] = true;

    loadYouTubeIframeAPI().then((YT) => {
      slotCreationInFlightRef.current[slot] = false;
      const host = slotContainerRefs[slot].current;
      if (!host || playersRef.current[slot]) return;

      const mountEl = document.createElement('div');
      host.innerHTML = '';
      host.appendChild(mountEl);

      const targetVid = slotVideoIdRef.current[slot] ?? initialVideoId;
      slotVideoIdRef.current[slot] = targetVid;

      const startAt = initialResumeRef.current;
      initialResumeRef.current = 0;

      const shouldPlayOnCreate =
        slotShouldPlayRef.current[slot] ||
        (slot === activeSlotRef.current &&
          desiredStateRef.current.isPlaying &&
          desiredStateRef.current.videoId === targetVid);
      slotShouldPlayRef.current[slot] = shouldPlayOnCreate;

      playersRef.current[slot] = new YT.Player(mountEl, {
        width: '100%',
        height: '100%',
        videoId: targetVid,
        playerVars: {
          autoplay: shouldPlayOnCreate ? 1 : 0,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          ...(startAt > 0 ? { start: startAt } : {}),
        },
        events: {
          onReady: (e) => {
            readyRef.current[slot] = true;
            applyEffectiveVolume(slot);

            const expectedVid = slotVideoIdRef.current[slot];
            const shouldPlay =
              slot === activeSlotRef.current && expectedVid === desiredStateRef.current.videoId
                ? desiredStateRef.current.isPlaying
                : slotShouldPlayRef.current[slot];
            slotShouldPlayRef.current[slot] = shouldPlay;

            if (!expectedVid) {
              try {
                e.target.stopVideo();
              } catch {
                // ignore
              }
              return;
            }

            if (expectedVid !== targetVid) {
              if (shouldPlay) {
                if (slot === activeSlotRef.current) {
                  awaitingPlayForVideoRef.current = expectedVid;
                  transitionGuardUntilRef.current = Date.now() + 2500;
                }
                e.target.loadVideoById(expectedVid, 0);
              } else {
                e.target.cueVideoById(expectedVid, 0);
              }
            } else if (shouldPlay) {
              if (slot === activeSlotRef.current) {
                awaitingPlayForVideoRef.current = expectedVid;
                transitionGuardUntilRef.current = Date.now() + 2500;
              }
              e.target.playVideo();
            }
          },
          onStateChange: (e) => {
            // Ignore all events from the outgoing/fading slot
            if (slot !== activeSlotRef.current) return;

            const curId = slotVideoIdRef.current[slot];
            const isTransitioning =
              (curId !== null && awaitingPlayForVideoRef.current === curId) ||
              Date.now() < transitionGuardUntilRef.current;

            if (e.data === 0) {
              awaitingPlayForVideoRef.current = null;
              transitionGuardUntilRef.current = 0;
              callbacksRef.current.onEnded();
            } else if (e.data === 1) {
              awaitingPlayForVideoRef.current = null;
              transitionGuardUntilRef.current = 0;
              callbacksRef.current.onStateSync(true);
            } else if (e.data === 2) {
              if (isTransitioning && desiredStateRef.current.isPlaying) {
                try {
                  e.target.playVideo();
                } catch {
                  // ignore
                }
                return;
              }
              awaitingPlayForVideoRef.current = null;
              callbacksRef.current.onStateSync(false);
            } else if (e.data === 5 && desiredStateRef.current.isPlaying && curId) {
              try {
                e.target.playVideo();
              } catch {
                // ignore
              }
            }
          },
          onError: () => {
            if (slot !== activeSlotRef.current) return;
            awaitingPlayForVideoRef.current = null;
            transitionGuardUntilRef.current = 0;
            callbacksRef.current.onError?.();
          },
        },
      });
    });
  };

  // Start crossfade between outgoingSlot and incomingSlot over durationSec
  const startCrossfade = (outSlot: SlotIndex, inSlot: SlotIndex, durationSec: number) => {
    clearCrossfade();
    fadeMultipliersRef.current[outSlot] = 1;
    fadeMultipliersRef.current[inSlot] = 0;
    applyEffectiveVolume(outSlot);
    applyEffectiveVolume(inSlot);

    const startedAt = Date.now();
    const totalMs = Math.max(500, durationSec * 1000);

    fadeIntervalRef.current = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const p = Math.min(1, elapsed / totalMs);

      // Equal-power crossfade curve
      fadeMultipliersRef.current[outSlot] = Math.cos(p * Math.PI * 0.5);
      fadeMultipliersRef.current[inSlot] = Math.sin(p * Math.PI * 0.5);
      applyEffectiveVolume(outSlot);
      applyEffectiveVolume(inSlot);

      if (p >= 1) {
        clearCrossfade();
        slotVideoIdRef.current[outSlot] = null;
        slotShouldPlayRef.current[outSlot] = false;
        const outPlayer = playersRef.current[outSlot];
        if (outPlayer && readyRef.current[outSlot]) {
          try {
            outPlayer.stopVideo();
          } catch {
            // ignore
          }
        }
        applyEffectiveVolume(inSlot);
      }
    }, 60);
  };

  // Fade out active slot only (e.g. switching from YouTube -> Local/Synth audio)
  const startSoloFadeOut = (outSlot: SlotIndex, durationSec: number) => {
    clearCrossfade();
    fadeMultipliersRef.current[outSlot] = 1;
    applyEffectiveVolume(outSlot);

    const startedAt = Date.now();
    const totalMs = Math.max(500, durationSec * 1000);

    fadeIntervalRef.current = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const p = Math.min(1, elapsed / totalMs);
      fadeMultipliersRef.current[outSlot] = Math.cos(p * Math.PI * 0.5);
      applyEffectiveVolume(outSlot);

      if (p >= 1) {
        clearCrossfade();
        slotVideoIdRef.current[outSlot] = null;
        slotShouldPlayRef.current[outSlot] = false;
        const outPlayer = playersRef.current[outSlot];
        if (outPlayer && readyRef.current[outSlot]) {
          try {
            outPlayer.stopVideo();
          } catch {
            // ignore
          }
        }
      }
    }, 60);
  };

  // Handle videoId changes
  useEffect(() => {
    const curSlot = activeSlotRef.current;
    const otherSlot: SlotIndex = curSlot === 0 ? 1 : 0;
    const cfSec = desiredStateRef.current.crossfadeSeconds;
    const shouldPlay = desiredStateRef.current.isPlaying;

    if (!videoId) {
      awaitingPlayForVideoRef.current = null;
      const hasPlayingVideo =
        Boolean(slotVideoIdRef.current[curSlot]) && playersRef.current[curSlot] && readyRef.current[curSlot];

      if (cfSec > 0 && hasPlayingVideo && slotShouldPlayRef.current[curSlot]) {
        // Move active slot pointer off the fading-out slot so its events are ignored
        activeSlotRef.current = otherSlot;
        setActiveSlot(otherSlot);
        startSoloFadeOut(curSlot, cfSec);
      } else {
        clearCrossfade();
        for (const s of [0, 1] as SlotIndex[]) {
          slotVideoIdRef.current[s] = null;
          slotShouldPlayRef.current[s] = false;
          if (playersRef.current[s] && readyRef.current[s]) {
            try {
              playersRef.current[s]!.stopVideo();
            } catch {
              // ignore
            }
          }
        }
      }
      return;
    }

    const curVideoId = slotVideoIdRef.current[curSlot];
    if (curVideoId === videoId) return;

    const canCrossfade =
      cfSec > 0 &&
      shouldPlay &&
      Boolean(curVideoId) &&
      Boolean(playersRef.current[curSlot]) &&
      readyRef.current[curSlot];

    if (canCrossfade) {
      // Crossfade: leave curSlot playing and ramp it down while newSlot ramps up
      const nextSlot = otherSlot;
      activeSlotRef.current = nextSlot;
      setActiveSlot(nextSlot);

      slotVideoIdRef.current[nextSlot] = videoId;
      slotShouldPlayRef.current[nextSlot] = true;
      skipPlayPauseEffectRef.current = true;
      awaitingPlayForVideoRef.current = videoId;
      transitionGuardUntilRef.current = Date.now() + 2800;

      startCrossfade(curSlot, nextSlot, cfSec);

      const nextPlayer = playersRef.current[nextSlot];
      if (nextPlayer && readyRef.current[nextSlot]) {
        applyEffectiveVolume(nextSlot);
        nextPlayer.loadVideoById(videoId, 0);
      } else {
        createSlotPlayer(nextSlot, videoId);
      }
      return;
    }

    // Standard switch (no crossfade)
    clearCrossfade();
    if (playersRef.current[otherSlot] && readyRef.current[otherSlot]) {
      slotVideoIdRef.current[otherSlot] = null;
      slotShouldPlayRef.current[otherSlot] = false;
      try {
        playersRef.current[otherSlot]!.stopVideo();
      } catch {
        // ignore
      }
    }

    slotVideoIdRef.current[curSlot] = videoId;
    slotShouldPlayRef.current[curSlot] = shouldPlay;
    fadeMultipliersRef.current[curSlot] = 1;

    const p = playersRef.current[curSlot];
    if (p && readyRef.current[curSlot]) {
      initialResumeRef.current = 0;
      skipPlayPauseEffectRef.current = true;
      applyEffectiveVolume(curSlot);
      if (shouldPlay) {
        awaitingPlayForVideoRef.current = videoId;
        transitionGuardUntilRef.current = Date.now() + 2500;
        p.loadVideoById(videoId, 0);
      } else {
        awaitingPlayForVideoRef.current = null;
        p.cueVideoById(videoId, 0);
      }
    } else {
      if (shouldPlay) {
        initialResumeRef.current = 0;
        awaitingPlayForVideoRef.current = videoId;
        transitionGuardUntilRef.current = Date.now() + 2500;
      }
      createSlotPlayer(curSlot, videoId);
    }
  }, [videoId]);

  // Handle explicit play/pause toggles on active slot without racing with loadVideoById
  useEffect(() => {
    if (skipPlayPauseEffectRef.current) {
      skipPlayPauseEffectRef.current = false;
      return;
    }
    const slot = activeSlotRef.current;
    if (videoId && slotVideoIdRef.current[slot] === videoId) {
      slotShouldPlayRef.current[slot] = isPlaying;
    }
    const p = playersRef.current[slot];
    if (!p || !readyRef.current[slot] || !videoId || slotVideoIdRef.current[slot] !== videoId) return;
    try {
      if (isPlaying) {
        awaitingPlayForVideoRef.current = videoId;
        transitionGuardUntilRef.current = Date.now() + 1500;
        p.playVideo();
      } else {
        // Also stop any fading-out slot on explicit pause
        const otherSlot: SlotIndex = slot === 0 ? 1 : 0;
        if (fadeIntervalRef.current !== null) {
          clearCrossfade();
          if (playersRef.current[otherSlot] && readyRef.current[otherSlot]) {
            slotVideoIdRef.current[otherSlot] = null;
            slotShouldPlayRef.current[otherSlot] = false;
            playersRef.current[otherSlot]!.stopVideo();
          }
          applyEffectiveVolume(slot);
        }
        awaitingPlayForVideoRef.current = null;
        transitionGuardUntilRef.current = 0;
        p.pauseVideo();
      }
    } catch {
      // ignore
    }
  }, [isPlaying, videoId]);

  // Sync volume & mute across both slots
  useEffect(() => {
    applyEffectiveVolume(0);
    applyEffectiveVolume(1);
  }, [volume, muted]);

  // Seek on active slot
  useEffect(() => {
    const slot = activeSlotRef.current;
    const p = playersRef.current[slot];
    if (!p || !readyRef.current[slot] || !seekTarget) return;
    try {
      p.seekTo(seekTarget.time, true);
    } catch {
      // ignore
    }
  }, [seekTarget]);

  // Poll time from active slot
  useEffect(() => {
    if (!videoId || !isPlaying) return;
    const id = window.setInterval(() => {
      const slot = activeSlotRef.current;
      const p = playersRef.current[slot];
      if (!p || !readyRef.current[slot]) return;
      try {
        const cur = p.getCurrentTime();
        const dur = p.getDuration();
        if (Number.isFinite(cur) && Number.isFinite(dur) && dur > 0) {
          callbacksRef.current.onTimeUpdate(cur, dur);
        }
      } catch {
        // ignore
      }
    }, 300);
    return () => clearInterval(id);
  }, [videoId, isPlaying]);

  useEffect(() => {
    return () => {
      clearCrossfade();
      for (const s of [0, 1] as SlotIndex[]) {
        if (playersRef.current[s]) {
          try {
            playersRef.current[s]!.destroy();
          } catch {
            // ignore
          }
          playersRef.current[s] = null;
          readyRef.current[s] = false;
        }
      }
    };
  }, []);

  return (
    <div className="relative w-full h-full">
      {([0, 1] as SlotIndex[]).map((slot) => {
        const isCurrentVisible = visible && activeSlot === slot;
        return (
          <div
            key={slot}
            className={
              isCurrentVisible
                ? 'w-full h-full'
                : 'fixed -left-[9999px] -top-[9999px] w-[200px] h-[200px] opacity-0 pointer-events-none'
            }
            aria-hidden={!isCurrentVisible}
          >
            <div ref={slotContainerRefs[slot]} className="w-full h-full" />
          </div>
        );
      })}
    </div>
  );
}

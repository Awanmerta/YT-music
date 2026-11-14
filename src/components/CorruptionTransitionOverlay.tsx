import { useCallback, useEffect, useRef } from 'react';
import { hexToRgb, mixRgb, normalizeHexColor } from '../utils/accentColor';

export interface CorruptionTransitionRequest {
  id: number;
  targetTheme: 'dark' | 'light';
  originX: number;
  originY: number;
  accentColor: string;
}

interface CorruptionTransitionOverlayProps {
  theme: 'dark' | 'light';
  accentColor: string;
  layoutKey?: string;
  request: CorruptionTransitionRequest | null;
  onComplete: (requestId: number) => void;
}

interface Tendril {
  angle: number;
  turnSpeed: number;
  wobbleFreq: number;
  wobblePhase: number;
  speedScale: number;
  thickness: number;
  branchAt: number;
  branchAngleOffset: number;
  points: Array<{ x: number; y: number }>;
  branchPoints: Array<{ x: number; y: number }>;
}

interface Lobe {
  angle: number;
  speedScale: number;
  radiusRatio: number;
}

interface Spore {
  angle: number;
  distRatio: number;
  appearAt: number;
  size: number;
}

interface PanelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const RESTING_SETTLE_Q = 0.58;

function createSeededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildRevealLobes(seed: number): Lobe[] {
  const rand = createSeededRandom(seed);
  return Array.from({ length: 20 }, (_, i) => ({
    angle: (i / 20) * Math.PI * 2 + (rand() - 0.5) * 0.25,
    speedScale: 0.78 + rand() * 0.48,
    radiusRatio: 0.26 + rand() * 0.2,
  }));
}

function buildThemePalette(targetTheme: 'dark' | 'light', rawAccent: string) {
  const accentColor = normalizeHexColor(rawAccent);
  const accentRgb = hexToRgb(accentColor);

  const settleVeilRgb: [number, number, number] =
    targetTheme === 'light'
      ? hexToRgb(mixRgb([228, 228, 234], accentRgb, 0.13))
      : hexToRgb(mixRgb([6, 6, 10], accentRgb, 0.06));
  const restingVeilRgb: [number, number, number] =
    targetTheme === 'light'
      ? settleVeilRgb
      : hexToRgb(mixRgb([36, 36, 44], accentRgb, 0.24));

  return {
    accentColor,
    finalShellColor: targetTheme === 'light' ? '#eff0f3' : '#000000',
    finalPanelColor: targetTheme === 'light' ? '#ffffff' : '#121212',
    prePanelColor:
      targetTheme === 'light'
        ? mixRgb([186, 186, 196], accentRgb, 0.16)
        : mixRgb([52, 52, 60], accentRgb, 0.18),
    preShellColor:
      targetTheme === 'light'
        ? mixRgb([166, 166, 176], accentRgb, 0.14)
        : mixRgb([34, 34, 40], accentRgb, 0.14),
    corruptionBodyColor: targetTheme === 'light' ? '#ffffff' : '#040406',
    settleVeilColor: mixRgb(settleVeilRgb, settleVeilRgb, 0),
    settleVeilRgb,
    restingVeilRgb,
    rimColor:
      targetTheme === 'light'
        ? mixRgb([96, 96, 108], accentRgb, 0.28)
        : mixRgb([34, 34, 42], accentRgb, 0.25),
    veinAlpha: targetTheme === 'light' ? 0.72 : 0.82,
    restingVeilAlpha: targetTheme === 'light' ? 0.34 : 0.36,
    restingRimAlpha: targetTheme === 'light' ? 0.09 : 0.18,
  };
}

export function CorruptionTransitionOverlay({
  theme,
  accentColor,
  layoutKey,
  request,
  onComplete,
}: CorruptionTransitionOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const isAnimatingRef = useRef(false);
  const lastSeedRef = useRef(1337);
  const lastViewportOriginRef = useRef<{ x: number; y: number } | null>(null);

  const measureAndPrepareCanvas = useCallback((canvas: HTMLCanvasElement) => {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width || window.innerWidth);
    const height = Math.max(1, rect.height || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const targetW = Math.max(1, Math.floor(width * dpr));
    const targetH = Math.max(1, Math.floor(height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const panelRects: PanelRect[] = Array.from(
      document.querySelectorAll<HTMLElement>('.corruption-panel')
    ).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        x: r.left - rect.left,
        y: r.top - rect.top,
        w: r.width,
        h: r.height,
      };
    });

    return { ctx, rect, width, height, panelRects };
  }, []);

  const drawBackdropFrame = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      panelRects: PanelRect[],
      shellColor: string,
      panelColor: string
    ) => {
      ctx.fillStyle = shellColor;
      ctx.fillRect(0, 0, width, height);
      if (panelRects.length > 0) {
        ctx.fillStyle = panelColor;
        for (const pr of panelRects) {
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(pr.x, pr.y, pr.w, pr.h, 12);
          } else {
            ctx.rect(pr.x, pr.y, pr.w, pr.h);
          }
          ctx.fill();
        }
      }
    },
    []
  );

  const drawSettleMist = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number,
      panelRects: PanelRect[],
      originX: number,
      originY: number,
      maxRadius: number,
      revealLobes: Lobe[],
      palette: ReturnType<typeof buildThemePalette>,
      q: number
    ) => {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      drawBackdropFrame(
        ctx,
        width,
        height,
        panelRects,
        palette.finalShellColor,
        palette.finalPanelColor
      );

      const eased = Math.max(0, 1 - Math.pow(1 - q, 2.0));
      const holeR = Math.max(1, maxRadius * eased * 1.3);

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.arc(originX, originY, Math.max(1, holeR * 0.66), 0, Math.PI * 2, true);
      for (const l of revealLobes) {
        const dist = holeR * l.speedScale;
        const lr = Math.max(6, dist * l.radiusRatio);
        const lx = originX + Math.cos(l.angle) * dist * 0.72;
        const ly = originY + Math.sin(l.angle) * dist * 0.72;
        ctx.moveTo(lx + lr, ly);
        ctx.arc(lx, ly, lr, 0, Math.PI * 2, true);
      }
      ctx.clip('evenodd');

      // Interpolate from full veil (1.0) into the persistent resting mist tint & opacity
      const t = Math.min(1, q / RESTING_SETTLE_Q);
      const veilAlpha = 1 - (1 - palette.restingVeilAlpha) * Math.pow(t, 1.6);
      ctx.globalAlpha = veilAlpha;
      ctx.fillStyle = mixRgb(palette.settleVeilRgb, palette.restingVeilRgb, t);
      ctx.fillRect(0, 0, width, height);

      const rimAlpha = 0.55 - (0.55 - palette.restingRimAlpha) * t;
      ctx.strokeStyle = palette.accentColor;
      ctx.globalAlpha = rimAlpha;
      ctx.lineWidth = 5 - 2.5 * t;
      ctx.beginPath();
      ctx.arc(originX, originY, Math.max(1, holeR * 0.66), 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
      ctx.globalAlpha = 1;
    },
    [drawBackdropFrame]
  );

  // Paint & keep persistent resting mist synced with theme, accentColor, view layout, and window size
  const paintRestingMist = useCallback(() => {
    if (isAnimatingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const prepared = measureAndPrepareCanvas(canvas);
    if (!prepared) return;

    const { ctx, rect, width, height, panelRects } = prepared;
    const vpOrigin = lastViewportOriginRef.current;
    const originX = vpOrigin ? vpOrigin.x - rect.left : width - 160;
    const originY = vpOrigin ? vpOrigin.y - rect.top : 96;
    const maxRadius = Math.hypot(
      Math.max(originX, width - originX),
      Math.max(originY, height - originY)
    );
    const revealLobes = buildRevealLobes(lastSeedRef.current);
    const palette = buildThemePalette(theme, accentColor);

    drawSettleMist(
      ctx,
      width,
      height,
      panelRects,
      originX,
      originY,
      maxRadius,
      revealLobes,
      palette,
      RESTING_SETTLE_Q
    );
  }, [theme, accentColor, measureAndPrepareCanvas, drawSettleMist]);

  useEffect(() => {
    paintRestingMist();
  }, [paintRestingMist, layoutKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      paintRestingMist();
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [paintRestingMist]);

  // Run corruption spread animation and settle into the persistent final mist state
  useEffect(() => {
    if (!request) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const prepared = measureAndPrepareCanvas(canvas);
    if (!prepared) {
      onCompleteRef.current(request.id);
      return;
    }

    const { ctx, rect, width, height, panelRects } = prepared;
    lastViewportOriginRef.current = { x: request.originX, y: request.originY };
    const seed = 4099 + request.id * 97;
    lastSeedRef.current = seed;
    const rand = createSeededRandom(seed);

    const originX = request.originX - rect.left;
    const originY = request.originY - rect.top;
    const { targetTheme, id } = request;
    const palette = buildThemePalette(targetTheme, request.accentColor);
    const maxRadius = Math.hypot(
      Math.max(originX, width - originX),
      Math.max(originY, height - originY)
    );
    const angleToCenter = Math.atan2(height * 0.55 - originY, width * 0.45 - originX);

    const tendrils: Tendril[] = Array.from({ length: 18 }, (_, i) => {
      const baseAngle =
        i < 5
          ? angleToCenter + (i - 2) * 0.34 + (rand() - 0.5) * 0.2
          : (i / 18) * Math.PI * 2 + (rand() - 0.5) * 0.35;
      return {
        angle: baseAngle,
        turnSpeed: (rand() - 0.5) * 0.9,
        wobbleFreq: 7 + rand() * 8,
        wobblePhase: rand() * Math.PI * 2,
        speedScale: 0.95 + rand() * 0.65,
        thickness: 5 + rand() * 9,
        branchAt: 0.22 + rand() * 0.35,
        branchAngleOffset: (rand() > 0.5 ? 1 : -1) * (0.35 + rand() * 0.45),
        points: [{ x: originX, y: originY }],
        branchPoints: [],
      };
    });

    const lobes: Lobe[] = Array.from({ length: 24 }, (_, i) => ({
      angle: (i / 24) * Math.PI * 2 + (rand() - 0.5) * 0.22,
      speedScale: 0.68 + rand() * 0.52,
      radiusRatio: 0.24 + rand() * 0.22,
    }));

    const revealLobes = buildRevealLobes(seed);

    const spores: Spore[] = Array.from({ length: 36 }, () => ({
      angle: rand() * Math.PI * 2,
      distRatio: 0.12 + rand() * 0.92,
      appearAt: 0.08 + rand() * 0.65,
      size: 4 + rand() * 12,
    }));

    const SPREAD_MS = 380;
    const SETTLE_MS = 340;
    const TOTAL_MS = SPREAD_MS + SETTLE_MS;

    let startTime: number | null = null;
    let finished = false;
    let rafId = 0;
    isAnimatingRef.current = true;

    const paintCorruptionLayer = (p: number) => {
      const eased = Math.max(0, 1 - Math.pow(1 - p, 1.85));
      const baseR = maxRadius * eased * 1.18;

      for (const tr of tendrils) {
        const last = tr.points[tr.points.length - 1];
        const targetDist = Math.min(maxRadius * 1.25, baseR * tr.speedScale * 1.22);
        const curDist = Math.hypot(last.x - originX, last.y - originY);
        if (targetDist > curDist + 10) {
          const steps = Math.min(4, Math.ceil((targetDist - curDist) / 28));
          for (let s = 1; s <= steps; s++) {
            const d = curDist + ((targetDist - curDist) * s) / steps;
            const norm = d / maxRadius;
            const a =
              tr.angle +
              tr.turnSpeed * norm * 0.45 +
              Math.sin(norm * tr.wobbleFreq + tr.wobblePhase) * 0.14;
            const nx = originX + Math.cos(a) * d;
            const ny = originY + Math.sin(a) * d;
            tr.points.push({ x: nx, y: ny });

            if (norm >= tr.branchAt && tr.branchPoints.length === 0) {
              tr.branchPoints.push({ x: nx, y: ny });
            } else if (tr.branchPoints.length > 0 && tr.branchPoints.length < 10) {
              const bLast = tr.branchPoints[tr.branchPoints.length - 1];
              const bDist = (targetDist - curDist) / steps;
              const ba = a + tr.branchAngleOffset + Math.sin(norm * 14 + tr.wobblePhase) * 0.12;
              tr.branchPoints.push({
                x: bLast.x + Math.cos(ba) * bDist * 0.9,
                y: bLast.y + Math.sin(ba) * bDist * 0.9,
              });
            }
          }
        }
      }

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.fillStyle = palette.rimColor;
      ctx.beginPath();
      ctx.arc(originX, originY, Math.max(1, baseR * 0.58 + 12), 0, Math.PI * 2);
      for (const l of lobes) {
        const dist = baseR * l.speedScale;
        const lr = Math.max(8, dist * l.radiusRatio + 12);
        const lx = originX + Math.cos(l.angle) * dist * 0.72;
        const ly = originY + Math.sin(l.angle) * dist * 0.72;
        ctx.moveTo(lx + lr, ly);
        ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      }
      ctx.fill();

      ctx.strokeStyle = palette.accentColor;
      ctx.globalAlpha = palette.veinAlpha;
      for (const tr of tendrils) {
        if (tr.points.length < 2) continue;
        ctx.lineWidth = Math.max(2, tr.thickness + 8);
        ctx.beginPath();
        ctx.moveTo(tr.points[0].x, tr.points[0].y);
        for (let k = 1; k < tr.points.length; k++) {
          ctx.lineTo(tr.points[k].x, tr.points[k].y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      ctx.fillStyle = palette.corruptionBodyColor;
      ctx.strokeStyle = palette.corruptionBodyColor;

      ctx.beginPath();
      ctx.arc(originX, originY, Math.max(0.5, baseR * 0.58), 0, Math.PI * 2);
      for (const l of lobes) {
        const dist = baseR * l.speedScale;
        const lr = Math.max(6, dist * l.radiusRatio);
        const lx = originX + Math.cos(l.angle) * dist * 0.72;
        const ly = originY + Math.sin(l.angle) * dist * 0.72;
        ctx.moveTo(lx + lr, ly);
        ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      }
      for (const sp of spores) {
        if (p < sp.appearAt) continue;
        const spGrow = Math.min(1, (p - sp.appearAt) * 5);
        const sd = maxRadius * sp.distRatio * Math.min(1, eased * 1.15);
        const sx = originX + Math.cos(sp.angle) * sd;
        const sy = originY + Math.sin(sp.angle) * sd;
        const sr = Math.max(0.5, sp.size * spGrow * (0.7 + eased * 1.6));
        ctx.moveTo(sx + sr, sy);
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      }
      ctx.fill();

      for (const tr of tendrils) {
        if (tr.points.length >= 2) {
          ctx.lineWidth = Math.max(1, tr.thickness + eased * 18);
          ctx.beginPath();
          ctx.moveTo(tr.points[0].x, tr.points[0].y);
          for (let k = 1; k < tr.points.length; k++) {
            ctx.lineTo(tr.points[k].x, tr.points[k].y);
          }
          ctx.stroke();
        }
        if (tr.branchPoints.length >= 2) {
          ctx.lineWidth = Math.max(3, tr.thickness * 0.65 + eased * 10);
          ctx.beginPath();
          ctx.moveTo(tr.branchPoints[0].x, tr.branchPoints[0].y);
          for (let k = 1; k < tr.branchPoints.length; k++) {
            ctx.lineTo(tr.branchPoints[k].x, tr.branchPoints[k].y);
          }
          ctx.stroke();
        }
      }
    };

    const paintSpread = (rawP: number) => {
      const p = Math.max(0, Math.min(1, rawP));
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      drawBackdropFrame(
        ctx,
        width,
        height,
        panelRects,
        palette.preShellColor,
        palette.prePanelColor
      );
      paintCorruptionLayer(p);

      if (p > 0.85) {
        ctx.globalAlpha = Math.min(1, (p - 0.85) / 0.15);
        ctx.fillStyle = palette.settleVeilColor;
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = 1;
      }
    };

    const finishIntoRestingMist = () => {
      if (finished) return;
      finished = true;
      isAnimatingRef.current = false;
      try {
        drawSettleMist(
          ctx,
          width,
          height,
          panelRects,
          originX,
          originY,
          maxRadius,
          revealLobes,
          palette,
          RESTING_SETTLE_Q
        );
      } finally {
        onCompleteRef.current(id);
      }
    };

    const tick = (now: number) => {
      try {
        if (startTime === null) startTime = now;
        const elapsed = Math.max(0, now - startTime);

        if (elapsed < SPREAD_MS) {
          paintSpread(elapsed / SPREAD_MS);
          rafId = window.requestAnimationFrame(tick);
          return;
        }

        if (elapsed < TOTAL_MS) {
          const progress = Math.max(0, Math.min(1, (elapsed - SPREAD_MS) / SETTLE_MS));
          const easedProgress = 1 - Math.pow(1 - progress, 2);
          drawSettleMist(
            ctx,
            width,
            height,
            panelRects,
            originX,
            originY,
            maxRadius,
            revealLobes,
            palette,
            easedProgress * RESTING_SETTLE_Q
          );
          rafId = window.requestAnimationFrame(tick);
          return;
        }

        finishIntoRestingMist();
      } catch {
        finishIntoRestingMist();
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      isAnimatingRef.current = false;
      window.cancelAnimationFrame(rafId);
    };
  }, [request, measureAndPrepareCanvas, drawBackdropFrame, drawSettleMist]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 z-[1] pointer-events-none w-full h-full"
    />
  );
}

import { useEffect, useMemo, useRef } from 'react';
import { Music2, Waypoints } from 'lucide-react';
import type { ParsedMidiSong } from '../types/midi';
import {
  buildMusicalPathSteps,
  evaluateBallTrajectory,
  projectPathWorldPoint,
  type MusicalPathStep,
  type PathPlatform,
} from '../utils/musicalPathLogic';

interface MusicalPathVisualizerProps {
  song: ParsedMidiSong | null;
  selectedTrackId: string | null;
  onSelectTrack: (trackId: string) => void;
  currentTime: number;
  isPlaying: boolean;
  transpose: number;
  getLiveSongTime: () => number;
  onLoadExample: () => void;
}

interface PathParticle {
  wx: number;
  wy: number;
  wz: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

interface LuminousWave {
  wx: number;
  wy: number;
  wz: number;
  color: string;
  noteLabel: string;
  life: number;
  maxLife: number;
  maxRadius: number;
}

interface PlatformImpactState {
  glow: number;
  dip: number;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(245, 158, 11, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const TRAIL_STEPS = 34;
const TRAIL_SPAN_SEC = 0.85;
const LOOKBACK_SEC = 1.35;
const LOOKAHEAD_SEC = 4.35;

export function MusicalPathVisualizer({
  song,
  selectedTrackId,
  onSelectTrack,
  currentTime,
  isPlaying,
  transpose,
  getLiveSongTime,
  onLoadExample,
}: MusicalPathVisualizerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Precompute 3D platform steps only when song, selected channel, or transpose changes
  const steps = useMemo<MusicalPathStep[]>(() => {
    if (!song) return [];
    return buildMusicalPathSteps(song.tracks, selectedTrackId, transpose);
  }, [song, selectedTrackId, transpose]);

  // Persistent FX & smooth camera refs (never wiped by React renders)
  const particlesRef = useRef<PathParticle[]>([]);
  const wavesRef = useRef<LuminousWave[]>([]);
  const platformFxRef = useRef<Map<string, PlatformImpactState>>(new Map());
  const triggeredStepsRef = useRef<Set<number>>(new Set());
  const cameraRef = useRef<{ x: number; y: number; z: number; initialized: boolean }>({
    x: 0,
    y: 0,
    z: 0,
    initialized: false,
  });
  const prevSongTimeRef = useRef<number>(0);
  const lastFrameMsRef = useRef<number>(0);
  const sizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 960,
    height: 440,
    dpr: 1,
  });

  const wakeLoopRef = useRef<() => void>(() => {});

  const stateRef = useRef({
    steps,
    currentTime,
    isPlaying,
    getLiveSongTime,
  });

  stateRef.current = {
    steps,
    currentTime,
    isPlaying,
    getLiveSongTime,
  };

  // Reset FX & snap camera cleanly when switching song, channel, or transpose
  useEffect(() => {
    particlesRef.current = [];
    wavesRef.current = [];
    platformFxRef.current.clear();
    triggeredStepsRef.current.clear();
    cameraRef.current.initialized = false;
    prevSongTimeRef.current = stateRef.current.getLiveSongTime();
    wakeLoopRef.current();
  }, [steps]);

  // Wake canvas immediately on play/pause/seek
  useEffect(() => {
    wakeLoopRef.current();
  }, [isPlaying, currentTime]);

  // MOUNT ONCE: High-FPS opaque 3D Canvas 2D renderer with zero flicker
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let rafId: number | null = null;
    let disposed = false;

    const syncCanvasDimensions = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(220, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelW = Math.floor(width * dpr);
      const pixelH = Math.floor(height * dpr);

      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW;
        canvas.height = pixelH;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
      }
      sizeRef.current = { width, height, dpr };
    };

    const triggerPlatformImpact = (platform: PathPlatform) => {
      platformFxRef.current.set(platform.uid, { glow: 1.0, dip: 1.0 });

      const intensity = 0.78 + platform.velocity * 0.45;
      wavesRef.current.push({
        wx: platform.worldX,
        wy: platform.worldY + 0.04,
        wz: platform.worldZ,
        color: platform.color,
        noteLabel: platform.noteName,
        life: 0,
        maxLife: 0.52,
        maxRadius: (1.55 + platform.velocity * 0.65) * intensity,
      });

      const count = Math.min(22, Math.round(14 * intensity));
      for (let i = 0; i < count; i++) {
        if (particlesRef.current.length > 260) break;
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
        const horizSpeed = (1.6 + Math.random() * 3.4) * intensity;
        particlesRef.current.push({
          wx: platform.worldX + (Math.random() - 0.5) * 0.35,
          wy: platform.worldY + 0.08,
          wz: platform.worldZ + (Math.random() - 0.5) * 0.35,
          vx: Math.cos(angle) * horizSpeed,
          vy: (2.8 + Math.random() * 4.2) * intensity,
          vz: Math.sin(angle) * horizSpeed,
          size: 1.8 + Math.random() * 2.4,
          color: i % 4 === 0 ? '#FFFFFF' : platform.color,
          life: 0,
          maxLife: 0.38 + Math.random() * 0.36,
        });
      }
    };

    const draw3DPlatform = (
      p: PathPlatform,
      camX: number,
      camY: number,
      camZ: number,
      width: number,
      height: number,
      fadeAlpha: number,
      fx: PlatformImpactState | undefined,
      isPast: boolean
    ) => {
      const glow = fx?.glow ?? 0;
      const dip = fx?.dip ?? 0;
      const yTop = p.worldY - dip * 0.32;
      const thickness = 0.34;
      const yBot = yTop - thickness;
      const hw = p.width * 0.5;
      const hd = p.depth * 0.5;

      // Project top 4 corners and bottom 4 corners of the 3D slab
      const tBL = projectPathWorldPoint(p.worldX - hw, yTop, p.worldZ - hd, camX, camY, camZ, width, height);
      const tBR = projectPathWorldPoint(p.worldX + hw, yTop, p.worldZ - hd, camX, camY, camZ, width, height);
      const tFR = projectPathWorldPoint(p.worldX + hw, yTop, p.worldZ + hd, camX, camY, camZ, width, height);
      const tFL = projectPathWorldPoint(p.worldX - hw, yTop, p.worldZ + hd, camX, camY, camZ, width, height);

      const bBR = projectPathWorldPoint(p.worldX + hw, yBot, p.worldZ - hd, camX, camY, camZ, width, height);
      const bFR = projectPathWorldPoint(p.worldX + hw, yBot, p.worldZ + hd, camX, camY, camZ, width, height);
      const bFL = projectPathWorldPoint(p.worldX - hw, yBot, p.worldZ + hd, camX, camY, camZ, width, height);
      const bBL = projectPathWorldPoint(p.worldX - hw, yBot, p.worldZ - hd, camX, camY, camZ, width, height);

      const centerTop = projectPathWorldPoint(p.worldX, yTop, p.worldZ, camX, camY, camZ, width, height);
      const pillarBottom = projectPathWorldPoint(p.worldX, yBot - 2.6, p.worldZ, camX, camY, camZ, width, height);

      ctx.save();
      ctx.globalAlpha = fadeAlpha;

      // Subtle under-platform light support pillar
      const pillarGrad = ctx.createLinearGradient(centerTop.x, centerTop.y, pillarBottom.x, pillarBottom.y);
      pillarGrad.addColorStop(0, hexToRgba(p.color, 0.14 + glow * 0.32));
      pillarGrad.addColorStop(1, hexToRgba(p.color, 0));
      ctx.beginPath();
      ctx.moveTo(bFL.x, bFL.y);
      ctx.lineTo(bFR.x, bFR.y);
      ctx.lineTo(pillarBottom.x + (bFR.x - bFL.x) * 0.28, pillarBottom.y);
      ctx.lineTo(pillarBottom.x - (bFR.x - bFL.x) * 0.28, pillarBottom.y);
      ctx.closePath();
      ctx.fillStyle = pillarGrad;
      ctx.fill();

      // Left-front extruded wall (x - hw)
      ctx.beginPath();
      ctx.moveTo(tBL.x, tBL.y);
      ctx.lineTo(tFL.x, tFL.y);
      ctx.lineTo(bFL.x, bFL.y);
      ctx.lineTo(bBL.x, bBL.y);
      ctx.closePath();
      ctx.fillStyle = glow > 0.05 ? hexToRgba(p.color, 0.32 + glow * 0.35) : '#121826';
      ctx.fill();
      ctx.strokeStyle = hexToRgba(p.color, 0.25 + glow * 0.45);
      ctx.lineWidth = 1;
      ctx.stroke();

      // Front-facing extruded wall (z + hd)
      ctx.beginPath();
      ctx.moveTo(tFL.x, tFL.y);
      ctx.lineTo(tFR.x, tFR.y);
      ctx.lineTo(bFR.x, bFR.y);
      ctx.lineTo(bFL.x, bFL.y);
      ctx.closePath();
      const frontGrad = ctx.createLinearGradient(tFL.x, tFL.y, bFR.x, bFR.y);
      frontGrad.addColorStop(0, hexToRgba(p.color, isPast ? 0.25 + glow * 0.55 : 0.42 + glow * 0.52));
      frontGrad.addColorStop(1, '#0B0F18');
      ctx.fillStyle = frontGrad;
      ctx.fill();
      ctx.strokeStyle = hexToRgba(p.color, 0.45 + glow * 0.5);
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Right-facing extruded wall (x + hw) if visible from camera angle
      ctx.beginPath();
      ctx.moveTo(tFR.x, tFR.y);
      ctx.lineTo(tBR.x, tBR.y);
      ctx.lineTo(bBR.x, bBR.y);
      ctx.lineTo(bFR.x, bFR.y);
      ctx.closePath();
      ctx.fillStyle = '#0E131E';
      ctx.fill();

      // Top glowing reflective face
      ctx.beginPath();
      ctx.moveTo(tBL.x, tBL.y);
      ctx.lineTo(tBR.x, tBR.y);
      ctx.lineTo(tFR.x, tFR.y);
      ctx.lineTo(tFL.x, tFL.y);
      ctx.closePath();

      const topGrad = ctx.createLinearGradient(tBL.x, tBL.y, tFR.x, tFR.y);
      if (glow > 0.08) {
        topGrad.addColorStop(0, '#FFFFFF');
        topGrad.addColorStop(0.35, hexToRgba(p.color, 0.92));
        topGrad.addColorStop(1, hexToRgba(p.color, 0.62));
      } else {
        topGrad.addColorStop(0, hexToRgba(p.color, isPast ? 0.22 : 0.46));
        topGrad.addColorStop(0.55, '#192233');
        topGrad.addColorStop(1, hexToRgba(p.color, isPast ? 0.16 : 0.34));
      }
      ctx.fillStyle = topGrad;
      ctx.fill();

      ctx.lineWidth = glow > 0.1 ? 2.2 : 1.4;
      ctx.strokeStyle = glow > 0.2 ? '#FFFFFF' : hexToRgba(p.color, isPast ? 0.55 : 0.9);
      ctx.stroke();

      // Additive bloom halo on active struck platform
      if (glow > 0.05) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const rad = Math.max(24, centerTop.scale * 1.45);
        const halo = ctx.createRadialGradient(centerTop.x, centerTop.y, 2, centerTop.x, centerTop.y, rad);
        halo.addColorStop(0, hexToRgba(p.color, glow * 0.68));
        halo.addColorStop(0.55, hexToRgba(p.color, glow * 0.22));
        halo.addColorStop(1, hexToRgba(p.color, 0));
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.ellipse(centerTop.x, centerTop.y, rad, rad * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Crisp note label centered on platform top
      if (centerTop.scale > 20) {
        const fontSize = Math.max(9, Math.min(13, Math.round(centerTop.scale * 0.28)));
        ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = glow > 0.25 ? '#0B0E14' : '#F3F5F8';
        ctx.fillText(p.noteName, centerTop.x, centerTop.y);
      }

      ctx.restore();
    };

    const drawFrame = (nowMs: number) => {
      if (disposed) return;
      rafId = null;

      const dt =
        lastFrameMsRef.current > 0
          ? Math.min(0.05, Math.max(0.002, (nowMs - lastFrameMsRef.current) / 1000))
          : 0.016;
      lastFrameMsRef.current = nowMs;

      const {
        steps: activeSteps,
        currentTime: propTime,
        isPlaying: playing,
        getLiveSongTime: readLiveTime,
      } = stateRef.current;

      const liveTime = playing ? readLiveTime() : propTime;

      // Clear step trigger cache on seek jumps
      const jumped =
        liveTime < prevSongTimeRef.current - 0.06 ||
        liveTime > prevSongTimeRef.current + 0.55;
      if (jumped) {
        triggeredStepsRef.current.clear();
        platformFxRef.current.clear();
      }
      prevSongTimeRef.current = liveTime;

      const { width, height, dpr } = sizeRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Evaluate bouncing orb trajectory at exact song time
      const ball = evaluateBallTrajectory(activeSteps, liveTime);

      // Trigger impact FX exactly once per step when orb lands
      if (ball.activeStepIndex >= 0 && !triggeredStepsRef.current.has(ball.activeStepIndex)) {
        const struckStep = activeSteps[ball.activeStepIndex];
        if (struckStep && liveTime - struckStep.time <= 0.18) {
          triggeredStepsRef.current.add(ball.activeStepIndex);
          for (const plat of struckStep.platforms) {
            triggerPlatformImpact(plat);
          }
        }
      }

      // Smooth spring-damped 3D camera following the musical path
      const camTargetX = ball.worldX + 2.2;
      const camTargetY =
        ball.activeStepIndex >= 0 && activeSteps[ball.activeStepIndex]
          ? activeSteps[ball.activeStepIndex].anchorY + 0.35
          : ball.worldY - 0.6;
      const camTargetZ = ball.worldZ * 0.35;

      if (!cameraRef.current.initialized || jumped) {
        cameraRef.current = {
          x: camTargetX,
          y: camTargetY,
          z: camTargetZ,
          initialized: true,
        };
      } else {
        const follow = 1 - Math.exp(-dt * 6.8);
        cameraRef.current.x += (camTargetX - cameraRef.current.x) * follow;
        cameraRef.current.y += (camTargetY - cameraRef.current.y) * follow;
        cameraRef.current.z += (camTargetZ - cameraRef.current.z) * follow;
      }

      const camX = cameraRef.current.x;
      const camY = cameraRef.current.y;
      const camZ = cameraRef.current.z;

      // Update platform impact glow + spring dip decay
      for (const [uid, fx] of platformFxRef.current.entries()) {
        fx.glow = Math.max(0, fx.glow - dt * 2.1);
        fx.dip = Math.max(0, fx.dip - dt * 6.2);
        if (fx.glow <= 0.01 && fx.dip <= 0.01) {
          platformFxRef.current.delete(uid);
        }
      }

      // Update expanding luminous waves
      for (let i = wavesRef.current.length - 1; i >= 0; i--) {
        const w = wavesRef.current[i];
        w.life += dt;
        if (w.life >= w.maxLife) {
          wavesRef.current.splice(i, 1);
        }
      }

      // Update 3D spark particles with gravity & drag
      for (let i = particlesRef.current.length - 1; i >= 0; i--) {
        const pt = particlesRef.current[i];
        pt.life += dt;
        if (pt.life >= pt.maxLife) {
          particlesRef.current.splice(i, 1);
        } else {
          pt.wx += pt.vx * dt;
          pt.wy += pt.vy * dt;
          pt.wz += pt.vz * dt;
          pt.vy -= 9.5 * dt;
          const drag = Math.pow(0.32, dt);
          pt.vx *= drag;
          pt.vz *= drag;
        }
      }

      // 1. OPAQUE DEEP SPACE STUDIO BACKDROP
      const bgGrad = ctx.createLinearGradient(0, 0, width * 0.25, height);
      bgGrad.addColorStop(0, '#06080E');
      bgGrad.addColorStop(0.45, '#0C1220');
      bgGrad.addColorStop(1, '#07090F');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Dynamic ambient aura anchored around the orb's projected zone
      const ballProj = projectPathWorldPoint(
        ball.worldX,
        ball.worldY + 0.36,
        ball.worldZ,
        camX,
        camY,
        camZ,
        width,
        height
      );
      const auraGrad = ctx.createRadialGradient(
        ballProj.x,
        ballProj.y,
        10,
        ballProj.x,
        ballProj.y,
        Math.max(width * 0.42, 320)
      );
      auraGrad.addColorStop(0, hexToRgba(ball.color, 0.16));
      auraGrad.addColorStop(0.45, 'rgba(56, 189, 248, 0.06)');
      auraGrad.addColorStop(1, 'rgba(6, 8, 14, 0)');
      ctx.fillStyle = auraGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. SUBTLE 3D PERSPECTIVE HORIZON GUIDE RAILS (reinforcing top-to-bottom & horizontal flow)
      ctx.save();
      const baseGridX = Math.floor(camX / 4) * 4;
      for (let gx = baseGridX - 12; gx <= baseGridX + 28; gx += 4) {
        const yRef = camY - 3.6 - (gx - camX) * 0.22;
        const pFar = projectPathWorldPoint(gx, yRef, -5.5, camX, camY, camZ, width, height);
        const pNear = projectPathWorldPoint(gx, yRef, 5.5, camX, camY, camZ, width, height);
        ctx.beginPath();
        ctx.moveTo(pFar.x, pFar.y);
        ctx.lineTo(pNear.x, pNear.y);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      for (let gz = -4.5; gz <= 4.5; gz += 2.25) {
        const pStart = projectPathWorldPoint(camX - 12, camY - 1.2, gz, camX, camY, camZ, width, height);
        const pEnd = projectPathWorldPoint(camX + 26, camY - 9.2, gz, camX, camY, camZ, width, height);
        ctx.beginPath();
        ctx.moveTo(pStart.x, pStart.y);
        ctx.lineTo(pEnd.x, pEnd.y);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.065)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();

      // 3. COLLECT VISIBLE STEPS IN WINDOW
      const visibleSteps: MusicalPathStep[] = [];
      for (let i = 0; i < activeSteps.length; i++) {
        const s = activeSteps[i];
        if (s.time < liveTime - LOOKBACK_SEC) continue;
        if (s.time > liveTime + LOOKAHEAD_SEC) break;
        visibleSteps.push(s);
      }

      // 4. SUBTLE CONNECTING PATH ARCS BETWEEN CONSECUTIVE STEPS
      if (visibleSteps.length > 1) {
        ctx.save();
        for (let i = 0; i < visibleSteps.length - 1; i++) {
          const sA = visibleSteps[i];
          const sB = visibleSteps[i + 1];
          const midX = (sA.anchorX + sB.anchorX) * 0.5;
          const midY = (sA.anchorY + sB.anchorY) * 0.5 + 0.9;
          const midZ = (sA.anchorZ + sB.anchorZ) * 0.5;

          const pA = projectPathWorldPoint(sA.anchorX, sA.anchorY + 0.05, sA.anchorZ, camX, camY, camZ, width, height);
          const pMid = projectPathWorldPoint(midX, midY, midZ, camX, camY, camZ, width, height);
          const pB = projectPathWorldPoint(sB.anchorX, sB.anchorY + 0.05, sB.anchorZ, camX, camY, camZ, width, height);

          const alpha =
            sB.time < liveTime
              ? 0.14
              : Math.min(0.42, (1 - Math.max(0, (sB.time - liveTime) / LOOKAHEAD_SEC)) * 0.55);

          ctx.beginPath();
          ctx.moveTo(pA.x, pA.y);
          ctx.quadraticCurveTo(pMid.x, pMid.y, pB.x, pB.y);
          ctx.strokeStyle = hexToRgba(sB.color, alpha);
          ctx.lineWidth = sB.time >= liveTime && sA.time <= liveTime ? 2.2 : 1.25;
          ctx.setLineDash(sB.time >= liveTime ? [5, 5] : []);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.restore();
      }

      // 5. SORT ALL VISIBLE 3D PLATFORMS BACK-TO-FRONT (PAINTER'S ALGORITHM BY DEPTH)
      interface RenderPlatformItem {
        platform: PathPlatform;
        depth: number;
        fadeAlpha: number;
        isPast: boolean;
      }

      const renderItems: RenderPlatformItem[] = [];
      for (const step of visibleSteps) {
        const dtFromNow = step.time - liveTime;
        const fadeIn =
          dtFromNow > LOOKAHEAD_SEC - 0.85
            ? Math.max(0, (LOOKAHEAD_SEC - dtFromNow) / 0.85)
            : 1;
        const fadeOut =
          dtFromNow < -LOOKBACK_SEC + 0.55
            ? Math.max(0, (dtFromNow + LOOKBACK_SEC) / 0.55)
            : 1;
        const fadeAlpha = Math.max(0, Math.min(1, fadeIn * fadeOut));
        const isPast = dtFromNow < -0.08;

        for (const p of step.platforms) {
          const proj = projectPathWorldPoint(p.worldX, p.worldY, p.worldZ, camX, camY, camZ, width, height);
          renderItems.push({
            platform: p,
            depth: proj.depth,
            fadeAlpha,
            isPast,
          });
        }
      }

      renderItems.sort((a, b) => b.depth - a.depth);

      // Draw parallel harmonic connector bridges behind platforms
      for (const step of visibleSteps) {
        if (step.platforms.length < 2) continue;
        const pFirst = step.platforms[0];
        const pLast = step.platforms[step.platforms.length - 1];
        const a = projectPathWorldPoint(pFirst.worldX, pFirst.worldY - 0.1, pFirst.worldZ, camX, camY, camZ, width, height);
        const b = projectPathWorldPoint(pLast.worldX, pLast.worldY - 0.1, pLast.worldZ, camX, camY, camZ, width, height);
        const fx = platformFxRef.current.get(pLast.uid);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = hexToRgba(step.color, 0.25 + (fx?.glow ?? 0) * 0.6);
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }

      // Draw depth-sorted 3D platforms
      for (const item of renderItems) {
        const fx = platformFxRef.current.get(item.platform.uid);
        draw3DPlatform(
          item.platform,
          camX,
          camY,
          camZ,
          width,
          height,
          item.fadeAlpha,
          fx,
          item.isPast
        );
      }

      // 6. EXPANDING LUMINOUS SHOCKWAVE RINGS (ONDAS LUMINOSAS)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const w of wavesRef.current) {
        const p = w.life / w.maxLife;
        const eased = 1 - Math.pow(1 - p, 3);
        const alpha = (1 - p) * 0.92;
        const pt = projectPathWorldPoint(w.wx, w.wy, w.wz, camX, camY, camZ, width, height);
        const rx = Math.max(8, eased * w.maxRadius * pt.scale * 0.78);
        const ry = rx * 0.44;

        // Soft impact bloom flash early in wave life
        if (p < 0.45) {
          const flashAlpha = (1 - p / 0.45) * 0.82;
          const flashRad = Math.max(18, pt.scale * 1.1);
          const fg = ctx.createRadialGradient(pt.x, pt.y, 1, pt.x, pt.y, flashRad);
          fg.addColorStop(0, `rgba(255, 255, 255, ${flashAlpha})`);
          fg.addColorStop(0.4, hexToRgba(w.color, flashAlpha * 0.65));
          fg.addColorStop(1, hexToRgba(w.color, 0));
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y, flashRad, flashRad * 0.5, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // Outer colored luminous ring
        ctx.beginPath();
        ctx.ellipse(pt.x, pt.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.strokeStyle = hexToRgba(w.color, alpha);
        ctx.lineWidth = Math.max(1.2, 3.2 * (1 - p));
        ctx.stroke();

        // Inner crisp white shock ring
        ctx.beginPath();
        ctx.ellipse(pt.x, pt.y, rx * 0.68, ry * 0.68, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.72})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.restore();

      // 7. SILKY ANALYTICAL PARABOLIC MOTION RIBBON TRAIL (RASTROS DE MOVIMENTO)
      if (activeSteps.length > 0 && liveTime > 0.02) {
        const actualSpan = Math.min(TRAIL_SPAN_SEC, liveTime);
        const trailPoints: Array<{ x: number; y: number; color: string }> = [];
        for (let i = 0; i <= TRAIL_STEPS; i++) {
          const frac = i / TRAIL_STEPS; // 0 = oldest tail, 1 = current orb
          const sampleTime = Math.max(0, liveTime - (1 - frac) * actualSpan);
          const sampleBall = evaluateBallTrajectory(activeSteps, sampleTime);
          const proj = projectPathWorldPoint(
            sampleBall.worldX,
            sampleBall.worldY + 0.36,
            sampleBall.worldZ,
            camX,
            camY,
            camZ,
            width,
            height
          );
          trailPoints.push({ x: proj.x, y: proj.y, color: sampleBall.color });
        }

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        for (let i = 1; i < trailPoints.length; i++) {
          const p0 = trailPoints[i - 1];
          const p1 = trailPoints[i];
          const ratio = i / (trailPoints.length - 1);

          // Outer colored comet ribbon
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.strokeStyle = hexToRgba(p1.color, ratio * ratio * 0.56);
          ctx.lineWidth = Math.max(1.5, ratio * 15);
          ctx.stroke();

          // Bright white energy core
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.strokeStyle = `rgba(255, 255, 255, ${ratio * ratio * 0.78})`;
          ctx.lineWidth = Math.max(0.8, ratio * 5);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 8. PARALLEL HARMONIC ECHO ORBS (for simultaneous chords)
      for (const echo of ball.parallelTargets) {
        const echoProj = projectPathWorldPoint(
          echo.worldX,
          echo.worldY + 0.3,
          echo.worldZ,
          camX,
          camY,
          camZ,
          width,
          height
        );
        const r = Math.max(6, echoProj.scale * 0.25);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const eg = ctx.createRadialGradient(echoProj.x, echoProj.y, 1, echoProj.x, echoProj.y, r * 2.2);
        eg.addColorStop(0, '#FFFFFF');
        eg.addColorStop(0.32, hexToRgba(echo.color, 0.85));
        eg.addColorStop(1, hexToRgba(echo.color, 0));
        ctx.fillStyle = eg;
        ctx.beginPath();
        ctx.arc(echoProj.x, echoProj.y, r * 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 9. PRIMARY BOUNCING MUSICAL ORB (BOLINHA / NOTA MUSICAL COM QUICADAS E BRILHO)
      if (activeSteps.length > 0) {
        const baseRadius = Math.max(11, Math.min(22, ballProj.scale * 0.34));
        const rx = baseRadius * ball.stretchX;
        const ry = baseRadius * ball.stretchY;

        // Grounded contact shadow on the current/nearest platform height
        const activeStep =
          ball.activeStepIndex >= 0 ? activeSteps[ball.activeStepIndex] : activeSteps[0];
        if (activeStep) {
          const heightAbove = Math.max(0, ball.worldY - activeStep.anchorY);
          const shadowScale = Math.max(0.25, 1 - heightAbove * 0.22);
          const shadowPt = projectPathWorldPoint(
            ball.worldX,
            activeStep.anchorY + 0.02,
            ball.worldZ,
            camX,
            camY,
            camZ,
            width,
            height
          );
          ctx.beginPath();
          ctx.ellipse(
            shadowPt.x,
            shadowPt.y,
            baseRadius * 1.15 * shadowScale,
            baseRadius * 0.45 * shadowScale,
            0,
            0,
            Math.PI * 2
          );
          ctx.fillStyle = `rgba(0, 0, 0, ${0.46 * shadowScale})`;
          ctx.fill();
        }

        // Additive outer radiant glow (brilho)
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const outerGlow = ctx.createRadialGradient(
          ballProj.x,
          ballProj.y,
          2,
          ballProj.x,
          ballProj.y,
          baseRadius * 3.1
        );
        outerGlow.addColorStop(0, 'rgba(255, 255, 255, 0.82)');
        outerGlow.addColorStop(0.28, hexToRgba(ball.color, 0.65));
        outerGlow.addColorStop(0.65, hexToRgba(ball.color, 0.18));
        outerGlow.addColorStop(1, hexToRgba(ball.color, 0));
        ctx.fillStyle = outerGlow;
        ctx.beginPath();
        ctx.arc(ballProj.x, ballProj.y, baseRadius * 3.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Main 3D shaded orb sphere with squash-and-stretch
        ctx.save();
        ctx.translate(ballProj.x, ballProj.y);
        ctx.scale(rx / baseRadius, ry / baseRadius);

        const sphereGrad = ctx.createRadialGradient(
          -baseRadius * 0.32,
          -baseRadius * 0.34,
          baseRadius * 0.1,
          0,
          0,
          baseRadius
        );
        sphereGrad.addColorStop(0, '#FFFFFF');
        sphereGrad.addColorStop(0.35, ball.color);
        sphereGrad.addColorStop(1, hexToRgba(ball.color, 0.85));

        ctx.beginPath();
        ctx.arc(0, 0, baseRadius, 0, Math.PI * 2);
        ctx.fillStyle = sphereGrad;
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.stroke();

        // Subtle musical note glyph centered inside the glowing orb
        ctx.font = `700 ${Math.round(baseRadius * 1.05)}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#0A0D14';
        ctx.fillText('♪', 0, 1);

        ctx.restore();
      }

      // 10. 3D SPARK PARTICLES (PARTÍCULAS DE IMPACTO)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const pt of particlesRef.current) {
        const alpha = 1 - pt.life / pt.maxLife;
        const proj = projectPathWorldPoint(pt.wx, pt.wy, pt.wz, camX, camY, camZ, width, height);
        const tailProj = projectPathWorldPoint(
          pt.wx - pt.vx * 0.028,
          pt.wy - pt.vy * 0.028,
          pt.wz - pt.vz * 0.028,
          camX,
          camY,
          camZ,
          width,
          height
        );

        ctx.beginPath();
        ctx.arc(proj.x, proj.y, Math.max(1.2, pt.size * alpha), 0, Math.PI * 2);
        ctx.fillStyle =
          pt.color === '#FFFFFF'
            ? `rgba(255, 255, 255, ${alpha})`
            : hexToRgba(pt.color, alpha);
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(proj.x, proj.y);
        ctx.lineTo(tailProj.x, tailProj.y);
        ctx.strokeStyle =
          pt.color === '#FFFFFF'
            ? `rgba(254, 243, 199, ${alpha * 0.8})`
            : hexToRgba(pt.color, alpha * 0.72);
        ctx.lineWidth = Math.max(1, pt.size * 0.75 * alpha);
        ctx.stroke();
      }
      ctx.restore();

      // Floating rising impact note labels
      for (const w of wavesRef.current) {
        const p = w.life / w.maxLife;
        const alpha = Math.min(1, (1 - p) * 1.2);
        const pt = projectPathWorldPoint(w.wx, w.wy + 0.55 + p * 1.25, w.wz, camX, camY, camZ, width, height);
        ctx.font = '700 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.fillText(w.noteLabel, pt.x, pt.y);
      }

      const hasLiveFx =
        wavesRef.current.length > 0 ||
        particlesRef.current.length > 0 ||
        platformFxRef.current.size > 0;

      if (playing || hasLiveFx) {
        rafId = requestAnimationFrame(drawFrame);
      } else {
        lastFrameMsRef.current = 0;
      }
    };

    const scheduleFrame = () => {
      if (disposed || rafId !== null) return;
      rafId = requestAnimationFrame(drawFrame);
    };

    wakeLoopRef.current = scheduleFrame;

    syncCanvasDimensions();
    const ro = new ResizeObserver(() => {
      syncCanvasDimensions();
      scheduleFrame();
    });
    ro.observe(container);
    scheduleFrame();

    return () => {
      disposed = true;
      wakeLoopRef.current = () => {};
      ro.disconnect();
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, []);

  const selectedTrack = song?.tracks.find((t) => t.id === selectedTrackId) ?? null;

  return (
    <section
      aria-label="Apresentação visual automática em Caminho Musical 3D"
      data-testid="musical-path-section"
      data-step-count={steps.length}
      data-selected-track={selectedTrack?.id ?? ''}
      className="flex-1 min-h-0 flex flex-col bg-[#06080E] border-t border-[#242934] relative overflow-hidden"
    >
      {/* Top Stage Header Bar: Single-Channel Selector */}
      <div className="shrink-0 px-3 sm:px-5 py-2 border-b border-[#1B202B] bg-[#10131A]/95 flex flex-wrap items-center justify-between gap-2 z-10">
        <div className="flex items-center gap-2.5 min-w-0">
          <Waypoints className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-[#EEF1F6] whitespace-nowrap">
            Caminho Musical 3D
          </span>
          <span className="text-[#2E3545] hidden sm:inline" aria-hidden="true">·</span>
          <span className="text-xs text-[#8E98AB] font-mono tabular-nums hidden sm:inline whitespace-nowrap">
            {steps.length} {steps.length === 1 ? 'plataforma' : 'plataformas'} · percurso automático
          </span>
        </div>

        {/* Dedicated Single-Channel Selector (works even when Mixer is hidden) */}
        {song && song.tracks.length > 0 && (
          <div className="flex items-center gap-2 min-w-0">
            <label
              htmlFor="path-channel-select"
              className="text-xs text-[#8E98AB] whitespace-nowrap shrink-0"
            >
              Canal no Caminho
            </label>
            {selectedTrack && (
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: selectedTrack.color }}
                aria-hidden="true"
              />
            )}
            <select
              id="path-channel-select"
              aria-label="Selecionar canal exibido no Caminho Musical"
              value={selectedTrackId ?? ''}
              onChange={(e) => onSelectTrack(e.target.value)}
              className="max-w-[280px] px-2.5 py-1 text-xs font-semibold text-[#F3F5F8] bg-[#161B24] hover:bg-[#1C222E] border border-[#283040] hover:border-[#39445A] rounded-md transition-colors cursor-pointer truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              {song.tracks.map((track) => (
                <option
                  key={track.id}
                  value={track.id}
                  className="bg-[#11141A] text-[#F3F5F8]"
                >
                  CH{String(track.channel + 1).padStart(2, '0')} · {track.instrumentName}
                  {track.customName ? ` (${track.customName})` : ''} · {track.noteCount} notas
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Uninterrupted 3D Perspective Canvas Viewport */}
      <div ref={containerRef} className="relative flex-1 min-h-0 w-full">
        <canvas
          ref={canvasRef}
          data-testid="musical-path-canvas"
          className="block w-full h-full"
        />

        {!song && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
            <div className="pointer-events-auto rounded-lg border border-[#283040] bg-[#11151E]/92 backdrop-blur-sm px-6 py-4 max-w-md">
              <p className="text-sm font-semibold text-[#F3F5F8]">
                Caminho Musical tridimensional automático
              </p>
              <p className="mt-1 text-xs text-[#9AA4B8]">
                Carregue um arquivo MIDI ou a música de exemplo e pressione Play para acompanhar a nota musical quicando pelas plataformas 3D com rastros, ondas luminosas e partículas.
              </p>
              <button
                type="button"
                onClick={onLoadExample}
                className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#0D0F13] bg-amber-500 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap"
              >
                <Music2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Carregar Música Exemplo</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
